import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

export const config = {
  port: Number(process.env.PORT || 4000),
  dataDir: process.env.DATA_DIR || path.join(root, 'data'),
  get dbPath() {
    return process.env.DB_PATH || path.join(this.dataDir, 'finance.db');
  },
  get vypiskiFilePath() {
    return path.join(this.dataDir, 'Выписки.xlsx');
  },
  adempiereUrl: process.env.ADEMPIERE_URL || 'http://localhost:4100',
  // Время ежедневного запуска обработки (по ТЗ 10:00, настраивается)
  scheduleCron: process.env.SCHEDULE_CRON || '0 10 * * *',
  timezone: process.env.TIMEZONE || 'Asia/Almaty',
  sessionTtlMs: 8 * 60 * 60 * 1000,
};
