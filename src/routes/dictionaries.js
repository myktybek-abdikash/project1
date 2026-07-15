// «Настройки формирования отчётов» (п. 7.2 ТЗ): три справочника.
// Доступ: админ/разработчик — все; фин.отдел — «Ставки удержаний»
// (по ТЗ ставки редактирует пользователь, остальные справочники — разработчик).
import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { requireRole } from '../middleware/auth.js';
import { logAction } from '../middleware/audit.js';

export const dictionariesRouter = Router();

const adminOnly = requireRole('admin');
const ratesAccess = requireRole('admin', 'finance');

dictionariesRouter.get('/settings', requireRole('admin', 'finance'), (req, res) => {
  res.render('settings/index', { title: 'Настройки формирования отчётов' });
});

// ---------- Справочник подразделений ----------
dictionariesRouter.get('/settings/departments', adminOnly, (req, res) => {
  const items = getDb().prepare('SELECT * FROM departments ORDER BY name').all();
  res.render('settings/departments', { title: 'Справочник подразделений', items });
});

dictionariesRouter.post('/settings/departments', adminOnly, (req, res) => {
  const { id, name, search_in_report } = req.body;
  const db = getDb();
  if (!name?.trim()) return res.redirect('/settings/departments');
  const flag = search_in_report ? 1 : 0;
  if (id) {
    db.prepare('UPDATE departments SET name = ?, search_in_report = ? WHERE id = ?')
      .run(name.trim(), flag, id);
  } else {
    db.prepare('INSERT INTO departments (name, search_in_report) VALUES (?, ?)')
      .run(name.trim(), flag);
  }
  logAction(req.user.id, 'dict.departments.save', `${id ? 'Изменено' : 'Добавлено'}: ${name}`);
  res.redirect('/settings/departments');
});

// ---------- Справочник ответственных лиц подразделений ----------
dictionariesRouter.get('/settings/responsible', adminOnly, (req, res) => {
  const db = getDb();
  const items = db.prepare(
    `SELECT rp.*, pm.full_name AS pm_name, head.full_name AS head_name,
            cp.name AS counterparty_name, d.name AS department_name
     FROM responsible_persons rp
     JOIN users pm ON pm.id = rp.pm_user_id
     JOIN users head ON head.id = rp.head_user_id
     JOIN counterparties cp ON cp.id = rp.counterparty_id
     JOIN departments d ON d.id = rp.department_id
     ORDER BY rp.id`
  ).all();
  const users = db.prepare('SELECT id, full_name, department_id FROM users ORDER BY full_name').all();
  const counterparties = db.prepare('SELECT id, name FROM counterparties ORDER BY name').all();
  const departments = db.prepare('SELECT id, name FROM departments ORDER BY name').all();
  res.render('settings/responsible', {
    title: 'Справочник ответственных лиц подразделений',
    items, users, counterparties, departments,
  });
});

dictionariesRouter.post('/settings/responsible', adminOnly, (req, res) => {
  const { id, pm_user_id, counterparty_id, region, activity_type, head_user_id } = req.body;
  const db = getDb();
  // Подразделение определяется автоматически по подразделению выбранного ПМ (п. 7.2.2 ТЗ)
  const pm = db.prepare('SELECT department_id FROM users WHERE id = ?').get(pm_user_id);
  if (!pm?.department_id) {
    return res.status(400).render('error', {
      title: 'Ошибка',
      message: 'У выбранного проектного менеджера не указано подразделение — назначьте его в карточке сотрудника.',
    });
  }
  if (id) {
    db.prepare(
      `UPDATE responsible_persons SET pm_user_id=?, counterparty_id=?, region=?,
         activity_type=?, head_user_id=?, department_id=? WHERE id=?`
    ).run(pm_user_id, counterparty_id, region, activity_type, head_user_id, pm.department_id, id);
  } else {
    db.prepare(
      `INSERT INTO responsible_persons
         (pm_user_id, counterparty_id, region, activity_type, head_user_id, department_id)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(pm_user_id, counterparty_id, region, activity_type, head_user_id, pm.department_id);
  }
  logAction(req.user.id, 'dict.responsible.save', `${id ? 'Изменена' : 'Добавлена'} запись`);
  res.redirect('/settings/responsible');
});

// ---------- Справочник ставок удержаний ----------
dictionariesRouter.get('/settings/rates', ratesAccess, (req, res) => {
  const db = getDb();
  const items = db.prepare(
    `SELECT wr.*, d.name AS department_name, cp.name AS counterparty_name
     FROM withholding_rates wr
     JOIN departments d ON d.id = wr.department_id
     JOIN counterparties cp ON cp.id = wr.counterparty_id
     ORDER BY wr.id`
  ).all();
  const departments = db.prepare('SELECT id, name FROM departments ORDER BY name').all();
  const counterparties = db.prepare('SELECT id, name FROM counterparties ORDER BY name').all();
  res.render('settings/rates', {
    title: 'Справочник ставок удержаний',
    items, departments, counterparties,
  });
});

dictionariesRouter.post('/settings/rates', ratesAccess, (req, res) => {
  const { id, rate_percent, department_id, counterparty_id, date_from, date_to, active } = req.body;
  const db = getDb();
  const flag = active ? 1 : 0;
  // Изменение ставки не влияет на уже сформированные отчёты (п. 7.2.2 ТЗ) —
  // ставка копируется в строку отчёта в момент формирования.
  if (id) {
    db.prepare(
      `UPDATE withholding_rates SET rate_percent=?, department_id=?, counterparty_id=?,
         date_from=?, date_to=?, active=? WHERE id=?`
    ).run(Number(rate_percent), department_id, counterparty_id, date_from, date_to, flag, id);
  } else {
    db.prepare(
      `INSERT INTO withholding_rates
         (rate_percent, department_id, counterparty_id, date_from, date_to, active)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(Number(rate_percent), department_id, counterparty_id, date_from, date_to, flag);
  }
  logAction(req.user.id, 'dict.rates.save', `${id ? 'Изменена' : 'Добавлена'} ставка ${rate_percent}%`);
  res.redirect('/settings/rates');
});
