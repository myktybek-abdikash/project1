// Групповые REST-запросы к Adempiere (п. 8 ТЗ). Оба запроса принимают массив
// объектов и возвращают массив объектов — по одному запросу на весь отчёт.
import { config } from '../config.js';

async function post(pathname, payload) {
  const res = await fetch(new URL(pathname, config.adempiereUrl), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Adempiere ${pathname}: HTTP ${res.status}`);
  }
  return res.json();
}

/**
 * Запрос №1 — получение номера подразделения.
 * Вход:  [{ invoiceNumber, binIin, amount }]
 * Выход: [{ invoiceNumber, departmentCode|null, counterparty, amount }]
 * Если для объекта подразделение не найдено, выполняется второй запрос
 * по № Контракта (Номер ДС) + БИН/ИИН — тем же извлечённым значением.
 */
export async function lookupDepartments(items) {
  if (items.length === 0) return [];
  const first = await post('/api/department-by-invoice', items.map((i) => ({
    invoiceNumber: i.invoiceNumber,
    binIin: i.binIin,
    amount: i.amount,
  })));
  const byKey = new Map(first.map((r) => [r.invoiceNumber, r]));

  const missing = items.filter((i) => !byKey.get(i.invoiceNumber)?.departmentCode);
  if (missing.length > 0) {
    const second = await post('/api/department-by-contract', missing.map((i) => ({
      contractNumber: i.invoiceNumber,
      binIin: i.binIin,
    })));
    for (const r of second) {
      if (r.departmentCode) byKey.set(r.contractNumber, { ...r, invoiceNumber: r.contractNumber });
    }
  }
  return items.map((i) => byKey.get(i.invoiceNumber) ?? { invoiceNumber: i.invoiceNumber, departmentCode: null });
}

/**
 * Запрос №2 — данные из отчёта о реализации.
 * Вход:  [{ value, departmentCode }] — value сопоставляется хотя бы с одним из полей
 *        (№ счёт-фактуры 1С / № Контракта / Номер счёта) на стороне Adempiere.
 * Выход: [{ invoiceNumber, departmentCode, pm, amount, counterparty, region, activityType }]
 *        или пустые записи, если ничего не найдено.
 */
export async function lookupSalesReport(items) {
  if (items.length === 0) return [];
  return post('/api/sales-report', items);
}
