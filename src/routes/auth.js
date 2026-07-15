import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { verifyPassword } from '../db/seed.js';
import { createSession, destroySession } from '../middleware/auth.js';
import { logAction } from '../middleware/audit.js';

export const authRouter = Router();

authRouter.get('/login', (req, res) => {
  if (req.user) return res.redirect('/reports');
  res.render('login', { title: 'Вход', error: null });
});

authRouter.post('/login', (req, res) => {
  const { login, password } = req.body;
  const user = getDb().prepare('SELECT * FROM users WHERE login = ?').get(login ?? '');
  if (!user || !verifyPassword(password ?? '', user.password_hash)) {
    return res.status(401).render('login', { title: 'Вход', error: 'Неверный логин или пароль' });
  }
  const token = createSession(user.id);
  logAction(user.id, 'auth.login');
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; Path=/; SameSite=Lax${secure}`);
  res.redirect('/reports');
});

authRouter.post('/logout', (req, res) => {
  if (req.sessionToken) destroySession(req.sessionToken);
  if (req.user) logAction(req.user.id, 'auth.logout');
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; Max-Age=0');
  res.redirect('/login');
});
