// Планировщик: ежедневный запуск обработки выписок в 10:00 (п. 7.3.2-1 ТЗ,
// время настраивается через SCHEDULE_CRON). Обрабатываются выписки предыдущего
// рабочего дня: вт → пн; пн → пт, сб, вс.
import cron from 'node-cron';
import { config } from '../config.js';
import { getDb } from '../db/connection.js';
import { previousBusinessDays } from './businessDays.js';
import { buildReportForDates } from './reportBuilder.js';

export async function runDailyProcessing({ now = new Date() } = {}) {
  const db = getDb();
  const dates = previousBusinessDays(now);
  const result = await buildReportForDates(db, dates, { now });
  if (result.status === 'empty') {
    console.log(`[scheduler] За ${dates.join(', ')} нет необработанных кредитовых транзакций`);
  } else {
    console.log(`[scheduler] Отчёт #${result.reportId} за ${dates.join(', ')}: ` +
      `${result.rowCount} строк, статус ${result.status}`);
  }
  return result;
}

export function startScheduler() {
  // timezone фиксирует «10:00 по ТЗ» независимо от таймзоны сервера/контейнера
  cron.schedule(config.scheduleCron, () => {
    runDailyProcessing().catch((err) => {
      console.error('[scheduler] Ошибка обработки выписок:', err);
      const db = getDb();
      db.prepare('INSERT INTO audit_log (user_id, action, details) VALUES (NULL, ?, ?)')
        .run('scheduler.error', String(err));
    });
  }, { timezone: config.timezone });
  console.log(`[scheduler] Расписание обработки выписок: cron «${config.scheduleCron}» (${config.timezone})`);
}
