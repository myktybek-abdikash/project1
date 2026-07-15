// Справочник «Ставки удержаний»: действующая ставка по контрагенту и подразделению
// на дату (date_from ≤ date ≤ date_to, запись активна).
// Отсутствие записи — ошибка данных: строка отчёта помечается красной.
// Для контрагентов без удержаний в справочнике заводится явная запись со ставкой 0 (по ТЗ).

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
     ORDER BY date_from DESC, id DESC LIMIT 1`
  ).get(departmentId, counterpartyId, isoDate, isoDate);
  return row ? row.rate_percent : null;
}

/**
 * Резерв = Сумма × % / 100; Остаток = Сумма − Резерв.
 * Расчёт в целых (тиыны × сотые доли процента), чтобы двоичный float
 * не терял полутиынные границы при округлении half-up.
 */
export function calcReserve(amount, ratePercent) {
  const tiyn = Math.round(amount * 100);
  const rateBp = Math.round(ratePercent * 100);
  const reserveTiyn = Math.round((tiyn * rateBp) / 10000);
  return { reserve: reserveTiyn / 100, rest: (tiyn - reserveTiyn) / 100 };
}
