// Справочник «Ставки удержаний»: действующая ставка по контрагенту и подразделению
// на дату (start_date ≤ date ≤ end_date, запись активна).
// По ТЗ для контрагентов без удержаний хранится запись со ставкой 0 —
// отсутствие записи трактуем как ставку не найдено (null), строка получит 0 %.

/**
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {number} departmentId
 * @param {number} counterpartyId
 * @param {string} isoDate YYYY-MM-DD
 * @returns {number|null} процент удержания или null, если записи нет
 */
export function getActiveRate(db, departmentId, counterpartyId, isoDate) {
  const row = db.prepare(
    `SELECT rate_percent FROM withholding_rates
     WHERE department_id = ? AND counterparty_id = ?
       AND active = 1 AND date_from <= ? AND date_to >= ?
     ORDER BY date_from DESC LIMIT 1`
  ).get(departmentId, counterpartyId, isoDate, isoDate);
  return row ? row.rate_percent : null;
}

/** Резерв = Сумма × % / 100; Остаток = Сумма − Резерв. Округление до тиынов (2 знака). */
export function calcReserve(amount, ratePercent) {
  const reserve = Math.round(amount * ratePercent) / 100;
  const rest = Math.round((amount - reserve) * 100) / 100;
  return { reserve, rest };
}
