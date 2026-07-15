import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDb } from '../src/db/connection.js';
import { getActiveRate, calcReserve } from '../src/services/withholdingRates.js';

function setupDb() {
  const db = openMemoryDb();
  const d = db.prepare('INSERT INTO departments (name) VALUES (?)').run('75П').lastInsertRowid;
  const c = db.prepare('INSERT INTO counterparties (name, bin_iin) VALUES (?, ?)')
    .run('АО "KASPI BANK"', '971240001315').lastInsertRowid;
  return { db, d, c };
}

test('находит активную ставку в периоде действия', () => {
  const { db, d, c } = setupDb();
  db.prepare(`INSERT INTO withholding_rates (rate_percent, department_id, counterparty_id, date_from, date_to, active)
              VALUES (12.7, ?, ?, '2025-01-01', '2025-12-31', 1)`).run(d, c);
  assert.equal(getActiveRate(db, d, c, '2025-10-21'), 12.7);
});

test('не находит ставку вне периода', () => {
  const { db, d, c } = setupDb();
  db.prepare(`INSERT INTO withholding_rates (rate_percent, department_id, counterparty_id, date_from, date_to, active)
              VALUES (12.7, ?, ?, '2025-01-01', '2025-12-31', 1)`).run(d, c);
  assert.equal(getActiveRate(db, d, c, '2026-01-01'), null);
});

test('игнорирует неактивные ставки', () => {
  const { db, d, c } = setupDb();
  db.prepare(`INSERT INTO withholding_rates (rate_percent, department_id, counterparty_id, date_from, date_to, active)
              VALUES (12.7, ?, ?, '2025-01-01', '2025-12-31', 0)`).run(d, c);
  assert.equal(getActiveRate(db, d, c, '2025-10-21'), null);
});

test('ставка 0 % — валидная запись (контрагент без удержаний)', () => {
  const { db, d, c } = setupDb();
  db.prepare(`INSERT INTO withholding_rates (rate_percent, department_id, counterparty_id, date_from, date_to, active)
              VALUES (0, ?, ?, '2025-01-01', '2025-12-31', 1)`).run(d, c);
  assert.equal(getActiveRate(db, d, c, '2025-10-21'), 0);
});

test('расчёт резерва и остатка — образец из ТЗ', () => {
  // 875200 × 12.7 % = 111150.4; 875200 − 111150.4 = 764049.6
  const { reserve, rest } = calcReserve(875200, 12.7);
  assert.equal(reserve, 111150.4);
  assert.equal(rest, 764049.6);
});

test('ставка 0 % — резерв 0, остаток равен сумме', () => {
  const { reserve, rest } = calcReserve(300000, 0);
  assert.equal(reserve, 0);
  assert.equal(rest, 300000);
});
