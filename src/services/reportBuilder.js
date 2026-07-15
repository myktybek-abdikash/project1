// Оркестрация процесса 7.3 ТЗ «Формирование отчёта о поступлениях»:
//   шаг 2: отбор транзакций (Кредит > 0) за предыдущий рабочий день;
//   шаг 3: извлечение номера из назначения платежа            → red при неудаче;
//   шаг 4: групповой запрос подразделений в Adempiere         → red при неудаче;
//   шаг 5: чекбокс «Искать данные в отчёте»:
//          false → справочник «Ответственные лица подразделений» (по подразделению),
//          true  → групповой запрос отчёта о реализации        → red при пустом ответе,
//                  сверка сумм по счёт-фактуре                 → yellow при расхождении,
//                  руководитель из справочника по Контрагент+Регион+Вид деятельности+ПМ;
//   шаг 6: активная ставка удержания → резерв и остаток;
//   шаг 7: без ошибок → публикация («Приходы» + файл «Выписки»),
//          с ошибками → отчёт виден только фин.отделу + одно уведомление.
import { extractInvoiceNumber } from './paymentPurposeParser.js';
import { getActiveRate, calcReserve } from './withholdingRates.js';
import { appendToVypiskiFile } from './vypiskiFile.js';
import * as defaultAdempiere from './adempiereClient.js';

const REQUIRED_FIELDS = [
  ['date', 'Дата'],
  ['department', 'Подразделение'],
  ['counterparty', 'Контрагент/Статья'],
  ['settlement_acc', 'Расчетный счет'],
  ['account_number', 'Номер р/с'],
  ['head_name', 'Руководитель'],
  ['pm_name', 'ПМ'],
  ['region', 'Регион'],
  ['activity_type', 'Вид деятельности'],
  ['amount', 'Сумма'],
  ['rate_percent', '% удержания'],
  ['reserve', 'Резерв'],
  ['amount_rest', 'Сумма (Остаток)'],
];

function markRed(row, reason) {
  row.row_status = 'red';
  row.error_reason = row.error_reason ? `${row.error_reason}; ${reason}` : reason;
}

function markYellow(row, reason) {
  if (row.row_status === 'red') return; // красный приоритетнее
  row.row_status = 'yellow';
  row.error_reason = row.error_reason ? `${row.error_reason}; ${reason}` : reason;
}

function getResponsibleByDepartment(db, departmentId) {
  return db.prepare(
    `SELECT rp.region, rp.activity_type,
            pm.full_name AS pm_name, head.full_name AS head_name
     FROM responsible_persons rp
     JOIN users pm ON pm.id = rp.pm_user_id
     JOIN users head ON head.id = rp.head_user_id
     WHERE rp.department_id = ?
     LIMIT 1`
  ).get(departmentId);
}

function getHeadByCombination(db, { counterparty, region, activityType, pm }) {
  return db.prepare(
    `SELECT head.full_name AS head_name
     FROM responsible_persons rp
     JOIN users pm ON pm.id = rp.pm_user_id
     JOIN users head ON head.id = rp.head_user_id
     JOIN counterparties cp ON cp.id = rp.counterparty_id
     WHERE cp.name = ? AND rp.region = ? AND rp.activity_type = ? AND pm.full_name = ?
     LIMIT 1`
  ).get(counterparty, region, activityType, pm);
}

/** Шаг 6: ставка, резерв, остаток. Возвращает true при успехе. */
function applyRate(db, row, isoToday) {
  const dept = db.prepare('SELECT id FROM departments WHERE name = ?').get(row.department);
  const cp = db.prepare('SELECT id FROM counterparties WHERE name = ?').get(row.counterparty);
  if (!dept || !cp) {
    markRed(row, !dept
      ? `Подразделение «${row.department}» отсутствует в справочнике`
      : `Контрагент «${row.counterparty}» отсутствует в справочнике`);
    return false;
  }
  const rate = getActiveRate(db, dept.id, cp.id, isoToday);
  if (rate === null) {
    markRed(row, 'Не найдена активная ставка в справочнике «Ставки удержаний»');
    return false;
  }
  const { reserve, rest } = calcReserve(row.amount, rate);
  row.rate_percent = rate;
  row.reserve = reserve;
  row.amount_rest = rest;
  return true;
}

/**
 * Формирует отчёт о поступлениях за указанные даты.
 * @returns {Promise<{reportId:number, status:string, rowCount:number}>}
 */
export async function buildReportForDates(db, dates, { adempiere = defaultAdempiere, now = new Date() } = {}) {
  const isoToday = now.toISOString().slice(0, 10);
  const placeholders = dates.map(() => '?').join(',');
  const txs = db.prepare(
    `SELECT * FROM statement_transactions
     WHERE date IN (${placeholders}) AND credit > 0
     ORDER BY id`
  ).all(...dates);

  const reportDate = dates.length === 1 ? dates[0] : `${dates[0]} … ${dates[dates.length - 1]}`;
  const reportId = db.prepare('INSERT INTO reports (report_date, status) VALUES (?, ?)')
    .run(reportDate, 'draft').lastInsertRowid;

  // Базовые поля строк из выписки (п. 1 ТЗ)
  const rows = txs.map((tx) => ({
    report_id: reportId,
    transaction_id: tx.id,
    date: tx.date,
    department: null,
    counterparty: tx.correspondent,
    settlement_acc: tx.settlement_acc,
    account_number: tx.account_number,
    head_name: null,
    pm_name: null,
    region: null,
    activity_type: null,
    amount: tx.credit,
    rate_percent: null,
    reserve: null,
    amount_rest: null,
    invoice_number: null,
    payment_purpose: tx.payment_purpose,
    sender_bin_iin: tx.sender_bin_iin,
    row_status: 'ok',
    error_reason: null,
  }));

  // Шаг 3: извлечение номера
  for (const row of rows) {
    row.invoice_number = extractInvoiceNumber(row.payment_purpose);
    if (!row.invoice_number) {
      markRed(row, 'В назначении платежа не найден номер счёта-фактуры/договора/счёта');
    }
  }

  // Шаг 4: групповой запрос подразделений (одним запросом на все строки)
  const withInvoice = rows.filter((r) => r.invoice_number);
  const deptResults = await adempiere.lookupDepartments(withInvoice.map((r) => ({
    invoiceNumber: r.invoice_number,
    binIin: r.sender_bin_iin,
    amount: r.amount,
  })));
  const deptByInvoice = new Map(deptResults.map((r) => [r.invoiceNumber, r]));
  for (const row of withInvoice) {
    const found = deptByInvoice.get(row.invoice_number);
    if (found?.departmentCode) {
      row.department = found.departmentCode;
    } else {
      markRed(row, 'Подразделение не найдено в Adempiere (по счёт-фактуре и контракту)');
    }
  }

  // Шаг 5: чекбокс «Искать данные в отчёте»
  const salesLookupRows = [];
  for (const row of rows) {
    if (!row.department) continue;
    const dept = db.prepare('SELECT * FROM departments WHERE name = ?').get(row.department);
    if (!dept) {
      markRed(row, `Подразделение «${row.department}» отсутствует в справочнике`);
      continue;
    }
    if (!dept.search_in_report) {
      const resp = getResponsibleByDepartment(db, dept.id);
      if (!resp) {
        markRed(row, 'Нет записи в справочнике «Ответственные лица подразделений»');
        continue;
      }
      row.head_name = resp.head_name;
      row.pm_name = resp.pm_name;
      row.region = resp.region;
      row.activity_type = resp.activity_type;
      applyRate(db, row, isoToday);
    } else {
      salesLookupRows.push(row);
    }
  }

  // Шаг 5 (чекбокс true): групповой запрос отчёта о реализации
  if (salesLookupRows.length > 0) {
    const salesResults = await adempiere.lookupSalesReport(salesLookupRows.map((r) => ({
      value: r.invoice_number,
      departmentCode: r.department,
    })));
    const salesByInvoice = new Map(
      salesResults.filter((r) => r && r.invoiceNumber).map((r) => [r.invoiceNumber, r])
    );
    for (const row of salesLookupRows) {
      const sales = salesByInvoice.get(row.invoice_number);
      if (!sales || !sales.pm) {
        markRed(row, 'Данные не найдены в отчёте о реализации');
        continue;
      }
      row.pm_name = sales.pm;
      row.region = sales.region;
      row.activity_type = sales.activityType;

      // Руководитель — по комбинации Контрагент + Регион + Вид деятельности + ПМ
      const head = getHeadByCombination(db, {
        counterparty: sales.counterparty ?? row.counterparty,
        region: sales.region,
        activityType: sales.activityType,
        pm: sales.pm,
      });
      if (head) {
        row.head_name = head.head_name;
      } else {
        markRed(row, 'Руководитель не найден в справочнике «Ответственные лица подразделений»');
      }

      // Шаг 6: сверка сумм — сумма по выписке по одной счёт-фактуре vs отчёт о реализации
      const statementSum = rows
        .filter((r) => r.invoice_number === row.invoice_number)
        .reduce((s, r) => s + r.amount, 0);
      if (Math.abs(statementSum - sales.amount) > 0.009) {
        markYellow(row,
          `Сумма по выписке (${statementSum}) не совпадает с суммой по отчёту о реализации (${sales.amount})`);
        continue;
      }
      row.amount = sales.amount;
      if (row.row_status !== 'red') applyRate(db, row, isoToday);
    }
  }

  persistRows(db, rows);
  finalizeReport(db, reportId);

  const status = db.prepare('SELECT status FROM reports WHERE id = ?').get(reportId).status;
  db.prepare(
    `UPDATE statement_transactions SET processed = 1 WHERE date IN (${placeholders}) AND credit > 0`
  ).run(...dates);
  db.prepare('INSERT INTO audit_log (user_id, action, details) VALUES (NULL, ?, ?)')
    .run('report.build', `Отчёт #${reportId} за ${reportDate}: строк ${rows.length}, статус ${status}`);

  if (status === 'public') await publishArtifacts(db, reportId);
  return { reportId, status, rowCount: rows.length };
}

function persistRows(db, rows) {
  const ins = db.prepare(
    `INSERT INTO report_rows
       (report_id, transaction_id, date, department, counterparty, settlement_acc,
        account_number, head_name, pm_name, region, activity_type, amount,
        rate_percent, reserve, amount_rest, invoice_number, payment_purpose,
        sender_bin_iin, row_status, error_reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const r of rows) {
    ins.run(r.report_id, r.transaction_id, r.date, r.department, r.counterparty,
      r.settlement_acc, r.account_number, r.head_name, r.pm_name, r.region,
      r.activity_type, r.amount, r.rate_percent, r.reserve, r.amount_rest,
      r.invoice_number, r.payment_purpose, r.sender_bin_iin, r.row_status, r.error_reason);
  }
}

/**
 * Шаг 7: выставляет статус отчёта и рассылает уведомление фин.отделу при ошибках.
 * Публикация артефактов (приходы, файл «Выписки») выполняется отдельно.
 */
export function finalizeReport(db, reportId) {
  const bad = db.prepare(
    `SELECT COUNT(*) AS c FROM report_rows WHERE report_id = ? AND row_status != 'ok'`
  ).get(reportId).c;
  const status = bad > 0 ? 'errors' : 'public';
  db.prepare('UPDATE reports SET status = ? WHERE id = ?').run(status, reportId);
  if (bad > 0) {
    // одно уведомление на отчёт каждому сотруднику фин.отдела
    const financeUsers = db.prepare(`SELECT id FROM users WHERE role = 'finance'`).all();
    const insN = db.prepare('INSERT INTO notifications (user_id, message, link) VALUES (?, ?, ?)');
    for (const u of financeUsers) {
      insN.run(u.id,
        `В отчёте о поступлениях #${reportId} обнаружены ошибки (${bad} строк). Требуется корректировка.`,
        `/reports/${reportId}`);
    }
  }
  return status;
}

/** Публикация: обновление «Приходов» и дозапись в файл «Выписки». */
export async function publishArtifacts(db, reportId) {
  const rows = db.prepare('SELECT * FROM report_rows WHERE report_id = ?').all(reportId);
  const already = db.prepare('SELECT COUNT(*) AS c FROM incomes WHERE report_id = ?').get(reportId).c;
  if (already > 0) return; // защита от повторной публикации

  const insIncome = db.prepare(
    'INSERT INTO incomes (department_id, date, amount, report_id) VALUES (?, ?, ?, ?)'
  );
  const insVypiski = db.prepare(
    `INSERT INTO vypiski_rows (date, customer, amount, payment_purpose, department, settlement_acc, report_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const fileRows = [];
  for (const r of rows) {
    const dept = db.prepare('SELECT id FROM departments WHERE name = ?').get(r.department);
    if (dept) insIncome.run(dept.id, r.date, r.amount_rest, reportId);
    insVypiski.run(r.date, r.counterparty, r.amount, r.payment_purpose, r.department, r.settlement_acc, reportId);
    fileRows.push({
      date: r.date,
      customer: r.counterparty,
      amount: r.amount,
      payment_purpose: r.payment_purpose,
      department: r.department,
      settlement_acc: r.settlement_acc,
    });
  }
  await appendToVypiskiFile(fileRows);
  db.prepare('INSERT INTO audit_log (user_id, action, details) VALUES (NULL, ?, ?)')
    .run('report.publish', `Отчёт #${reportId}: приходы и файл «Выписки» обновлены`);
}

/**
 * Ручная корректировка (п. 7 ТЗ): сотрудник исправил строку и нажал
 * «Одобрить и сохранить» — повторяем шаги 4–6 для строки на основе её данных.
 * Ручное одобрение снимает жёлтое предупреждение о расхождении сумм.
 */
export function reprocessRow(db, rowId, { now = new Date() } = {}) {
  const isoToday = now.toISOString().slice(0, 10);
  const row = db.prepare('SELECT * FROM report_rows WHERE id = ?').get(rowId);
  if (!row) throw new Error(`Строка ${rowId} не найдена`);

  row.row_status = 'ok';
  row.error_reason = null;

  // ставка/резерв: пересчитываем всегда от текущих значений строки
  if (row.department && row.counterparty && row.amount > 0) {
    applyRate(db, row, isoToday);
  }
  const missing = REQUIRED_FIELDS
    .filter(([key]) => row[key] === null || row[key] === undefined || row[key] === '')
    .map(([, label]) => label);
  if (missing.length > 0 && row.row_status === 'ok') {
    markRed(row, `Не заполнены поля: ${missing.join(', ')}`);
  }

  db.prepare(
    `UPDATE report_rows SET department=?, counterparty=?, settlement_acc=?, account_number=?,
       head_name=?, pm_name=?, region=?, activity_type=?, amount=?, rate_percent=?,
       reserve=?, amount_rest=?, row_status=?, error_reason=?
     WHERE id = ?`
  ).run(row.department, row.counterparty, row.settlement_acc, row.account_number,
    row.head_name, row.pm_name, row.region, row.activity_type, row.amount,
    row.rate_percent, row.reserve, row.amount_rest, row.row_status, row.error_reason, rowId);
  return row;
}

/** После ручных правок: пересчитать статус отчёта и опубликовать, если ошибок не осталось. */
export async function refreshReportStatus(db, reportId) {
  const status = finalizeReport(db, reportId);
  if (status === 'public') await publishArtifacts(db, reportId);
  return status;
}
