// Демо-данные: пользователи, справочники и выписки «за предыдущий рабочий день»
// с кейсами всех ветвей процесса (успех, красные строки, жёлтая строка).
import fs from 'node:fs';
import { scryptSync, randomBytes } from 'node:crypto';
import { previousBusinessDays } from '../services/businessDays.js';

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  return scryptSync(password, salt, 32).toString('hex') === hash;
}

export function seed(db, { now = new Date() } = {}) {
  const days = previousBusinessDays(now);
  const txDate = days[days.length - 1]; // последний «прилипший» день

  const insDept = db.prepare('INSERT INTO departments (name, search_in_report) VALUES (?, ?)');
  const d75 = insDept.run('75П', 0).lastInsertRowid;
  const d7 = insDept.run('7П', 1).lastInsertRowid;
  const d71 = insDept.run('71П', 1).lastInsertRowid;

  const insUser = db.prepare(
    'INSERT INTO users (login, password_hash, full_name, role, department_id) VALUES (?, ?, ?, ?, ?)'
  );
  const demoHash = hashPassword('demo');
  const uFinance = insUser.run('finance', demoHash, 'Жанеля Абдикаш', 'finance', null).lastInsertRowid;
  const uPmArtur = insUser.run('pm', demoHash, 'Артур Ким', 'pm', d7).lastInsertRowid;
  const uPmDana = insUser.run('pm2', demoHash, 'Дана Серикова', 'pm', d71).lastInsertRowid;
  const uHead = insUser.run('head', demoHash, 'Бауржан Оспанов', 'head', d7).lastInsertRowid;
  insUser.run('admin', demoHash, 'Администратор Портала', 'admin', null);

  const insCp = db.prepare('INSERT INTO counterparties (name, bin_iin) VALUES (?, ?)');
  const cpKaspi = insCp.run('АО "KASPI BANK"', '971240001315').lastInsertRowid;
  const cpStroy = insCp.run('ТОО "Стройинвест KZ"', '123456789012').lastInsertRowid;
  insCp.run('ТОО "Аноним Капитал"', '555555555555');
  insCp.run('АО "Энергосбыт"', '444444444444');
  const cpKartel = insCp.run('ТОО "Картел Логистика"', '333333333333').lastInsertRowid;

  const insResp = db.prepare(
    `INSERT INTO responsible_persons
       (pm_user_id, counterparty_id, region, activity_type, head_user_id, department_id)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  // 75П (чекбокс false): данные берутся из справочника по подразделению
  insResp.run(uPmArtur, cpKaspi, 'Алматы', 'Услуги связи', uHead, d75);
  // 7П (чекбокс true): руководитель ищется по Контрагент + Регион + Вид деятельности + ПМ
  insResp.run(uPmArtur, cpStroy, 'Алматы', 'СМР', uHead, d7);
  // 71П (чекбокс true)
  insResp.run(uPmDana, cpKartel, 'Чимкент, Туркестанская область', 'Транспортировка', uHead, d71);

  const insRate = db.prepare(
    `INSERT INTO withholding_rates
       (rate_percent, department_id, counterparty_id, date_from, date_to, active)
     VALUES (?, ?, ?, ?, ?, 1)`
  );
  // 875200 × 12.7 % = 111150.4 — образец из ТЗ
  insRate.run(12.7, d75, cpKaspi, '2025-01-01', '2027-12-31');
  insRate.run(5, d7, cpStroy, '2025-01-01', '2027-12-31');
  // по ТЗ: для контрагентов без удержаний хранится запись со ставкой 0
  insRate.run(0, d71, cpKartel, '2025-01-01', '2027-12-31');

  const insTx = db.prepare(
    `INSERT INTO statement_transactions
       (date, correspondent, sender_bin_iin, settlement_acc, account_number,
        payment_purpose, debit, credit)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  // 1. Успех: № найден, 75П (чекбокс false), ставка 12.7 %
  insTx.run(txDate, 'АО "KASPI BANK"', '971240001315', 'Аврора 77 БЦК - Бисен СМР',
    'KZ258562203109686640', 'Оплата по счету №СФ-1001 за оказанные услуги', 0, 875200);
  // 2. Успех: № найден вторым запросом (по контракту), 7П (чекбокс true), суммы сходятся
  insTx.run(txDate, 'ТОО "Стройинвест KZ"', '123456789012', 'Аврора Сервис - Алмата КУПРИН7п',
    'KZ538562203109686111', 'За товары. Предоплата к Договору № S101-09/025 от 19.02.2025 г.', 0, 518287.37);
  // 3. Красная: в назначении платежа нет номера
  insTx.run(txDate, 'ТОО "Аноним Капитал"', '555555555555', 'Аврора 77 БЦК',
    'KZ118562203109686222', 'Пополнение оборотных средств', 0, 250000);
  // 4. Красная: номер есть, но Adempiere не находит подразделение
  insTx.run(txDate, 'АО "Энергосбыт"', '444444444444', 'Аврора 77 БЦК',
    'KZ778562203109686333', 'Оплата ЭСФ ESF-777 за электроэнергию', 0, 120000);
  // 5. Жёлтая: 71П (чекбокс true), сумма по выписке 300000 ≠ 280000 в отчёте о реализации
  insTx.run(txDate, 'ТОО "Картел Логистика"', '333333333333', 'Аврора Транс - Чимкент',
    'KZ998562203109686444', 'Оплата по счету INV-555 за транспортные услуги', 0, 300000);
  // 6. Не кредит: дебетовая операция, в отчёт не попадает
  insTx.run(txDate, 'АО "Народный Банк"', '940140000385', 'Аврора 77 БЦК',
    'KZ008562203109686555', 'Комиссия банка за обслуживание счета №KOM-1', 15000, 0);

  db.prepare('INSERT INTO audit_log (user_id, action, details) VALUES (NULL, ?, ?)')
    .run('seed', `Демо-данные созданы, выписки за ${txDate}`);

  return { txDate, users: { uFinance, uPmArtur, uPmDana, uHead } };
}

// CLI: node src/db/seed.js — пересоздаёт файл БД с нуля
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const { config } = await import('../config.js');
  fs.mkdirSync(config.dataDir, { recursive: true });
  if (fs.existsSync(config.dbPath)) fs.rmSync(config.dbPath);
  const { getDb, closeDb } = await import('./connection.js');
  const db = getDb();
  const { txDate } = seed(db);
  closeDb();
  console.log(`✔ БД пересоздана: ${config.dbPath}`);
  console.log(`✔ Демо-выписки за ${txDate}; пользователи: finance/pm/pm2/head/admin, пароль: demo`);
}
