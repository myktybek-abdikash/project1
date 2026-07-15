// Интеграционный тест построителя отчёта: in-memory БД + фейковый Adempiere
// (те же данные, что в мок-сервисе). Проверяет все ветви процесса 7.3 ТЗ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDb } from '../src/db/connection.js';
import { seed } from '../src/db/seed.js';
import { buildReportForDates, reprocessRow, finalizeReport } from '../src/services/reportBuilder.js';
import { previousBusinessDays } from '../src/services/businessDays.js';

// Фейковый Adempiere — та же логика, что mock-adempiere/server.js, без HTTP
const fakeAdempiere = {
  async lookupDepartments(items) {
    const byInvoice = {
      'СФ-1001|971240001315': '75П',
      'INV-555|333333333333': '71П',
    };
    const byContract = {
      'S101-09/025|123456789012': '7П',
    };
    return items.map((i) => ({
      invoiceNumber: i.invoiceNumber,
      departmentCode: byInvoice[`${i.invoiceNumber}|${i.binIin}`]
        ?? byContract[`${i.invoiceNumber}|${i.binIin}`]
        ?? null,
    }));
  },
  async lookupSalesReport(items) {
    const data = {
      'S101-09/025': {
        invoiceNumber: 'S101-09/025', pm: 'Артур Ким', amount: 518287.37,
        counterparty: 'ТОО "Стройинвест KZ"', region: 'Алматы', activityType: 'СМР',
      },
      'INV-555': {
        invoiceNumber: 'INV-555', pm: 'Дана Серикова', amount: 280000,
        counterparty: 'ТОО "Картел Логистика"',
        region: 'Чимкент, Туркестанская область', activityType: 'Транспортировка',
      },
    };
    return items.map((i) => data[i.value] ?? { invoiceNumber: i.value, pm: null });
  },
};

async function buildDemoReport() {
  const db = openMemoryDb();
  const now = new Date(2026, 6, 15); // среда
  seed(db, { now });
  const dates = previousBusinessDays(now);
  const result = await buildReportForDates(db, dates, { adempiere: fakeAdempiere, now });
  return { db, result };
}

test('отчёт: 5 кредитовых строк, дебетовая не попадает', async () => {
  const { db, result } = await buildDemoReport();
  assert.equal(result.rowCount, 5);
  const rows = db.prepare('SELECT * FROM report_rows ORDER BY id').all();
  assert.ok(!rows.some((r) => r.counterparty === 'АО "Народный Банк"'));
});

test('успешная строка (чекбокс false): данные из справочника, расчёт по образцу ТЗ', async () => {
  const { db } = await buildDemoReport();
  const row = db.prepare(`SELECT * FROM report_rows WHERE counterparty = 'АО "KASPI BANK"'`).get();
  assert.equal(row.row_status, 'ok');
  assert.equal(row.department, '75П');
  assert.equal(row.head_name, 'Бауржан Оспанов');
  assert.equal(row.pm_name, 'Артур Ким');
  assert.equal(row.rate_percent, 12.7);
  assert.equal(row.reserve, 111150.4);
  assert.equal(row.amount_rest, 764049.6);
});

test('строка через второй запрос (по контракту) и отчёт о реализации', async () => {
  const { db } = await buildDemoReport();
  const row = db.prepare(`SELECT * FROM report_rows WHERE invoice_number = 'S101-09/025'`).get();
  assert.equal(row.row_status, 'ok');
  assert.equal(row.department, '7П');
  assert.equal(row.region, 'Алматы');
  assert.equal(row.activity_type, 'СМР');
  assert.equal(row.head_name, 'Бауржан Оспанов'); // по комбинации из справочника
});

test('красная строка: номер не найден в назначении платежа', async () => {
  const { db } = await buildDemoReport();
  const row = db.prepare(`SELECT * FROM report_rows WHERE counterparty = 'ТОО "Аноним Капитал"'`).get();
  assert.equal(row.row_status, 'red');
  assert.match(row.error_reason, /не найден номер/);
});

test('красная строка: Adempiere не нашёл подразделение', async () => {
  const { db } = await buildDemoReport();
  const row = db.prepare(`SELECT * FROM report_rows WHERE invoice_number = 'ESF-777'`).get();
  assert.equal(row.row_status, 'red');
  assert.match(row.error_reason, /Подразделение не найдено/);
});

test('жёлтая строка: расхождение сумм с отчётом о реализации', async () => {
  const { db } = await buildDemoReport();
  const row = db.prepare(`SELECT * FROM report_rows WHERE invoice_number = 'INV-555'`).get();
  assert.equal(row.row_status, 'yellow');
  assert.match(row.error_reason, /не совпадает/);
});

test('отчёт с ошибками: статус errors, уведомление фин.отделу, приходов нет', async () => {
  const { db, result } = await buildDemoReport();
  assert.equal(result.status, 'errors');
  const notif = db.prepare('SELECT * FROM notifications').all();
  assert.equal(notif.length, 1); // одно уведомление сотруднику фин.отдела
  assert.equal(db.prepare('SELECT COUNT(*) c FROM incomes').get().c, 0);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM vypiski_rows').get().c, 0);
});

test('корректировка строки: заполнение полей делает строку ok и пересчитывает резерв', async () => {
  const { db } = await buildDemoReport();
  const row = db.prepare(`SELECT * FROM report_rows WHERE counterparty = 'ТОО "Аноним Капитал"'`).get();
  // фин.сотрудник добавил ставку и заполнил строку
  const dept = db.prepare(`SELECT id FROM departments WHERE name = '75П'`).get();
  const cp = db.prepare(`SELECT id FROM counterparties WHERE name = 'ТОО "Аноним Капитал"'`).get();
  db.prepare(`INSERT INTO withholding_rates (rate_percent, department_id, counterparty_id, date_from, date_to, active)
              VALUES (10, ?, ?, '2025-01-01', '2027-12-31', 1)`).run(dept.id, cp.id);
  db.prepare(`UPDATE report_rows SET department='75П', head_name='Бауржан Оспанов', pm_name='Артур Ким',
              region='Алматы', activity_type='Услуги связи' WHERE id = ?`).run(row.id);

  const updated = reprocessRow(db, row.id, { now: new Date(2026, 6, 15) });
  assert.equal(updated.row_status, 'ok');
  assert.equal(updated.rate_percent, 10);
  assert.equal(updated.reserve, 25000);
  assert.equal(updated.amount_rest, 225000);
});

test('незаполненная строка остаётся красной с перечнем полей', async () => {
  const { db } = await buildDemoReport();
  const row = db.prepare(`SELECT * FROM report_rows WHERE counterparty = 'ТОО "Аноним Капитал"'`).get();
  const updated = reprocessRow(db, row.id, { now: new Date(2026, 6, 15) });
  assert.equal(updated.row_status, 'red');
});

test('finalizeReport: без ошибок → public', async () => {
  const { db } = await buildDemoReport();
  db.prepare(`UPDATE report_rows SET row_status = 'ok', error_reason = NULL`).run();
  assert.equal(finalizeReport(db, 1), 'public');
});

// --- кейсы из адверсариального ревью ---

test('идемпотентность: повторный запуск не создаёт дубликат отчёта', async () => {
  const { db } = await buildDemoReport();
  const second = await buildReportForDates(db, previousBusinessDays(new Date(2026, 6, 15)),
    { adempiere: fakeAdempiere, now: new Date(2026, 6, 15) });
  assert.equal(second.status, 'empty');
  assert.equal(second.reportId, null);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM reports').get().c, 1);
});

test('несколько платежей по одной СФ: сумма строки НЕ перезаписывается итогом реализации', async () => {
  const db = openMemoryDb();
  const now = new Date(2026, 6, 15);
  seed(db, { now });
  const txDate = previousBusinessDays(now)[0];
  // две частичные оплаты по одной счёт-фактуре MULTI-1 (71П, чекбокс true)
  const ins = db.prepare(
    `INSERT INTO statement_transactions
       (date, correspondent, sender_bin_iin, settlement_acc, account_number, payment_purpose, debit, credit)
     VALUES (?, 'ТОО "Картел Логистика"', '333333333333', 'Аврора Транс', 'KZ001', ?, 0, ?)`);
  ins.run(txDate, 'Оплата по счету MULTI-1, часть 1', 500000);
  ins.run(txDate, 'Оплата по счету MULTI-1, часть 2', 500000);
  const adempiere = {
    async lookupDepartments(items) {
      return items.map((i) => ({ invoiceNumber: i.invoiceNumber,
        departmentCode: i.invoiceNumber === 'MULTI-1' ? '71П' : null }));
    },
    async lookupSalesReport(items) {
      return items.map((i) => i.value === 'MULTI-1'
        ? { invoiceNumber: 'MULTI-1', departmentCode: '71П', pm: 'Дана Серикова',
            amount: 1000000, counterparty: 'ТОО "Картел Логистика"',
            region: 'Чимкент, Туркестанская область', activityType: 'Транспортировка' }
        : { invoiceNumber: i.value, pm: null });
    },
  };
  // обрабатываем только эти две транзакции: остальные пометим processed
  db.prepare(`UPDATE statement_transactions SET processed = 1 WHERE payment_purpose NOT LIKE '%MULTI-1%'`).run();
  await buildReportForDates(db, [txDate], { adempiere, now });
  const rows = db.prepare(`SELECT amount, amount_rest, row_status FROM report_rows`).all();
  assert.equal(rows.length, 2);
  for (const r of rows) {
    assert.equal(r.row_status, 'ok');       // 500000+500000 = 1000000 — суммы сходятся
    assert.equal(r.amount, 500000);         // кредит выписки, не итог реализации
    assert.equal(r.amount_rest, 500000);    // ставка 0 % для Картел+71П
  }
});

test('уведомление не дублируется при повторной проверке статуса', async () => {
  const { db } = await buildDemoReport();
  finalizeReport(db, 1);
  finalizeReport(db, 1);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM notifications').get().c, 1);
});

test('падение Adempiere не оставляет отчёт-сироту', async () => {
  const db = openMemoryDb();
  const now = new Date(2026, 6, 15);
  seed(db, { now });
  const broken = {
    async lookupDepartments() { throw new Error('Adempiere недоступен'); },
    async lookupSalesReport() { throw new Error('Adempiere недоступен'); },
  };
  await assert.rejects(
    () => buildReportForDates(db, previousBusinessDays(now), { adempiere: broken, now }));
  assert.equal(db.prepare('SELECT COUNT(*) c FROM reports').get().c, 0);
  // транзакции не помечены обработанными — следующий запуск их подхватит
  assert.equal(db.prepare('SELECT COUNT(*) c FROM statement_transactions WHERE processed = 1').get().c, 0);
});
