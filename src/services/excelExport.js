// Выгрузка отчёта о поступлениях в .xlsx (п. TO BE-2 ТЗ) с сохранением
// подсветки строк: красный — отсутствуют данные, жёлтый — расхождение сумм.
import ExcelJS from 'exceljs';
import { formatRu } from './businessDays.js';

const HEADERS = [
  '№', 'Дата', 'Подразделение', 'Контрагент / Статья', 'Расчетный счет', 'Номер р/с',
  'Руководитель', 'ПМ', 'Регион', 'Вид деятельности', 'Сумма', '% удержания',
  'Резерв', 'Сумма (Остаток)', 'Статус', 'Причина ошибки',
];

const FILL = {
  red: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8CBCB' } },
  yellow: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2B3' } },
};

/** @returns {Promise<Buffer>} готовый .xlsx */
export async function exportReportToExcel(report, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Отчёт ${report.id}`);
  const periodRu = report.report_date.replace(/\d{4}-\d{2}-\d{2}/g, formatRu);
  ws.addRow([`Отчёт о поступлениях № ${report.id} за ${periodRu}`]);
  ws.mergeCells(1, 1, 1, HEADERS.length);
  ws.getRow(1).font = { bold: true, size: 14 };
  ws.addRow(HEADERS).font = { bold: true };

  rows.forEach((r, idx) => {
    const row = ws.addRow([
      idx + 1, formatRu(r.date), r.department, r.counterparty, r.settlement_acc,
      r.account_number, r.head_name, r.pm_name, r.region, r.activity_type,
      r.amount, r.rate_percent, r.reserve, r.amount_rest,
      r.row_status === 'ok' ? '' : (r.row_status === 'red' ? 'Ошибка' : 'Предупреждение'),
      r.error_reason ?? '',
    ]);
    if (FILL[r.row_status]) {
      row.eachCell({ includeEmpty: true }, (cell) => { cell.fill = FILL[r.row_status]; });
    }
  });

  const widths = [5, 12, 14, 32, 30, 24, 20, 20, 28, 18, 14, 12, 14, 16, 14, 45];
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.views = [{ state: 'frozen', ySplit: 2 }];

  return Buffer.from(await wb.xlsx.writeBuffer());
}
