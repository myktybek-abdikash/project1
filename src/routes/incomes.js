// Раздел «Приходы»: суммы остатков по подразделениям, обновляется автоматически
// после публикации отчёта о поступлениях.
import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { requireRole } from '../middleware/auth.js';

export const incomesRouter = Router();

incomesRouter.get('/incomes', requireRole('finance', 'admin'), (req, res) => {
  const db = getDb();
  const totals = db.prepare(
    `SELECT d.name AS department, ROUND(SUM(i.amount), 2) AS total
     FROM incomes i JOIN departments d ON d.id = i.department_id
     GROUP BY d.name ORDER BY d.name`
  ).all();
  const items = db.prepare(
    `SELECT i.*, d.name AS department FROM incomes i
     JOIN departments d ON d.id = i.department_id
     ORDER BY i.id DESC LIMIT 200`
  ).all();
  res.render('incomes', { title: 'Приходы', totals, items });
});
