// Серверный файл «Выписки»: строки хранятся в таблице vypiski_rows и параллельно
// дописываются в data/Выписки.xlsx (замена файла «Выписки 2021–2025» из AS IS).
import fs from 'node:fs';
import ExcelJS from 'exceljs';
import { config } from '../config.js';
import { formatRu } from './businessDays.js';

const COLUMNS = [
  { header: 'Дата', key: 'date', width: 12 },
  { header: 'Заказчик', key: 'customer', width: 35 },
  { header: 'Сумма', key: 'amount', width: 15 },
  { header: 'Төлемнің мақсаты / Назначение платежа', key: 'payment_purpose', width: 60 },
  { header: 'Подразделение', key: 'department', width: 15 },
  { header: 'Расчётный счёт', key: 'settlement_acc', width: 35 },
];

/** Дописывает строки отчёта в файл «Выписки» (создаёт файл при первом обращении). */
export async function appendToVypiskiFile(rows) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const wb = new ExcelJS.Workbook();
  let ws;
  if (fs.existsSync(config.vypiskiFilePath)) {
    await wb.xlsx.readFile(config.vypiskiFilePath);
    ws = wb.worksheets[0];
  } else {
    ws = wb.addWorksheet('Выписки');
    ws.columns = COLUMNS;
    ws.getRow(1).font = { bold: true };
  }
  for (const r of rows) {
    ws.addRow([
      formatRu(r.date),
      r.customer,
      r.amount,
      r.payment_purpose,
      r.department,
      r.settlement_acc,
    ]);
  }
  await wb.xlsx.writeFile(config.vypiskiFilePath);
}
