// Раздел «Выписки — Транзакции по выпискам» + ручной запуск обработки
// (в проде процесс стартует планировщиком в 10:00; кнопка — для теста и повторов).
import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { requireRole } from '../middleware/auth.js';
import { logAction } from '../middleware/audit.js';
import { runDailyProcessing } from '../services/scheduler.js';

export const statementsRouter = Router();

statementsRouter.get('/statements', requireRole('finance', 'admin'), (req, res) => {
  const txs = getDb().prepare(
    'SELECT * FROM statement_transactions ORDER BY date DESC, id DESC LIMIT 200'
  ).all();
  res.render('statements', {
    title: 'Выписки — Транзакции по выпискам',
    txs,
    processed: req.query.processed ?? null,
    error: req.query.error ?? null,
  });
});

statementsRouter.post('/statements/process', requireRole('finance', 'admin'), async (req, res) => {
  try {
    const result = await runDailyProcessing();
    if (result.status === 'empty') {
      logAction(req.user.id, 'statements.process', 'Ручной запуск: необработанных транзакций нет');
      return res.redirect(`/statements?error=${encodeURIComponent('Необработанных кредитовых транзакций за предыдущий рабочий день нет — все уже обработаны.')}`);
    }
    logAction(req.user.id, 'statements.process',
      `Ручной запуск: отчёт #${result.reportId}, строк ${result.rowCount}, статус ${result.status}`);
    res.redirect(`/reports/${result.reportId}`);
  } catch (err) {
    logAction(req.user.id, 'statements.process.error', String(err));
    res.redirect(`/statements?error=${encodeURIComponent('Ошибка обработки: ' + err.message)}`);
  }
});
