// Уведомления в личном кабинете (п. 7 ТЗ) + аудит-лог для администратора.
import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const notificationsRouter = Router();

notificationsRouter.get('/notifications', requireAuth, (req, res) => {
  const items = getDb().prepare(
    'SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 100'
  ).all(req.user.id);
  res.render('notifications', { title: 'Уведомления', items });
});

notificationsRouter.post('/notifications/:id/read', requireAuth, (req, res) => {
  const db = getDb();
  // link выбирается тем же условием, что и UPDATE — чужое уведомление недоступно
  const item = db.prepare('SELECT link FROM notifications WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user.id);
  res.redirect(item?.link || '/notifications');
});

notificationsRouter.get('/audit', requireRole('admin'), (req, res) => {
  const items = getDb().prepare(
    `SELECT a.*, u.full_name FROM audit_log a
     LEFT JOIN users u ON u.id = a.user_id
     ORDER BY a.id DESC LIMIT 300`
  ).all();
  res.render('audit', { title: 'Аудит-лог', items });
});
