// Сессии на подписанных случайных токенах (in-memory) + ролевой доступ.
import { randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { getDb } from '../db/connection.js';

const sessions = new Map(); // token -> { userId, expires }

export function createSession(userId) {
  const token = randomBytes(24).toString('hex');
  sessions.set(token, { userId, expires: Date.now() + config.sessionTtlMs });
  return token;
}

export function destroySession(token) {
  sessions.delete(token);
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

/** Подгружает пользователя в req.user / res.locals.user по cookie sid. */
export function attachUser(req, res, next) {
  const token = parseCookies(req).sid;
  const session = token && sessions.get(token);
  if (session && session.expires > Date.now()) {
    const user = getDb().prepare(
      'SELECT id, login, full_name, role, department_id FROM users WHERE id = ?'
    ).get(session.userId);
    if (user) {
      req.user = user;
      req.sessionToken = token;
    }
  }
  res.locals.user = req.user ?? null;
  res.locals.unreadCount = req.user
    ? getDb().prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND is_read = 0')
        .get(req.user.id).c
    : 0;
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.redirect('/login');
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.redirect('/login');
    if (!roles.includes(req.user.role)) {
      return res.status(403).render('error', { title: 'Доступ запрещён', message: 'У вашей роли нет доступа к этому разделу.' });
    }
    next();
  };
}
