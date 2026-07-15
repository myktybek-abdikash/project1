// Аудит-лог: все действия пользователей фиксируются с timestamp и ID (НФТ-6 ТЗ).
import { getDb } from '../db/connection.js';

export function logAction(userId, action, details = null) {
  getDb().prepare('INSERT INTO audit_log (user_id, action, details) VALUES (?, ?, ?)')
    .run(userId ?? null, action, details);
}

/** Автоматически логирует все изменяющие запросы (POST/PUT/DELETE). */
export function auditMiddleware(req, res, next) {
  if (req.method !== 'GET' && req.user) {
    logAction(req.user.id, `${req.method} ${req.path}`);
  }
  next();
}
