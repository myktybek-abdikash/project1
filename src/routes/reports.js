// Отчёты о поступлениях: список с фильтрами по ролям, просмотр с подсветкой,
// редактирование строк фин.отделом, выгрузка в Excel.
import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { requireAuth } from '../middleware/auth.js';
import { logAction } from '../middleware/audit.js';
import { reprocessRow, refreshReportStatus } from '../services/reportBuilder.js';
import { exportReportToExcel } from '../services/excelExport.js';

export const reportsRouter = Router();

/**
 * Видимость по ТЗ (7.1): фин.отдел и админ — все отчёты; ПМ и руководитель —
 * только опубликованные отчёты, где они назначены ответственными (свои строки).
 */
function visibleReports(db, user) {
  if (user.role === 'finance' || user.role === 'admin') {
    return db.prepare('SELECT * FROM reports ORDER BY id DESC').all();
  }
  // доступ ПМ/руководителя — по ID пользователя, а не по ФИО (однофамильцы)
  const field = user.role === 'pm' ? 'pm_user_id' : 'head_user_id';
  return db.prepare(
    `SELECT DISTINCT r.* FROM reports r
     JOIN report_rows rr ON rr.report_id = r.id
     WHERE r.status = 'public' AND rr.${field} = ?
     ORDER BY r.id DESC`
  ).all(user.id);
}

function reportRowsForUser(db, reportId, user, filters = {}) {
  const cond = ['rr.report_id = ?'];
  const params = [reportId];
  if (user.role === 'pm') { cond.push('rr.pm_user_id = ?'); params.push(user.id); }
  if (user.role === 'head') { cond.push('rr.head_user_id = ?'); params.push(user.id); }
  if (filters.pm) { cond.push('rr.pm_name LIKE ?'); params.push(`%${filters.pm}%`); }
  if (filters.head) { cond.push('rr.head_name LIKE ?'); params.push(`%${filters.head}%`); }
  if (filters.counterparty) { cond.push('rr.counterparty LIKE ?'); params.push(`%${filters.counterparty}%`); }
  if (filters.department) { cond.push('rr.department = ?'); params.push(filters.department); }
  return getDb().prepare(
    `SELECT rr.* FROM report_rows rr WHERE ${cond.join(' AND ')} ORDER BY rr.id`
  ).all(...params);
}

function canSeeReport(db, report, user) {
  if (user.role === 'finance' || user.role === 'admin') return true;
  if (report.status !== 'public') return false;
  return reportRowsForUser(db, report.id, user).length > 0;
}

reportsRouter.get('/reports', requireAuth, (req, res) => {
  const db = getDb();
  let reports = visibleReports(db, req.user);
  // Фильтры по ролям (BPMN): фин.отдел — все; руководитель — дата/ПМ/контрагент;
  // ПМ — дата/контрагент. Непредусмотренные ролью параметры отбрасываются.
  const isFinance = req.user.role === 'finance' || req.user.role === 'admin';
  const { date, counterparty } = req.query;
  const pm = (isFinance || req.user.role === 'head') ? req.query.pm : undefined;
  const head = isFinance ? req.query.head : undefined;
  const department = isFinance ? req.query.department : undefined;
  if (date) reports = reports.filter((r) => r.created_at.startsWith(date));
  if (pm || head || counterparty || department) {
    reports = reports.filter((r) =>
      reportRowsForUser(db, r.id, req.user, { pm, head, counterparty, department }).length > 0);
  }
  const departments = db.prepare('SELECT name FROM departments ORDER BY name').all();
  res.render('reports/list', {
    title: 'Отчёты о поступлениях',
    reports, departments,
    filters: { date: date ?? '', pm: pm ?? '', head: head ?? '', counterparty: counterparty ?? '', department: department ?? '' },
  });
});

reportsRouter.get('/reports/:id', requireAuth, (req, res) => {
  const db = getDb();
  const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id);
  if (!report || !canSeeReport(db, report, req.user)) {
    return res.status(404).render('error', { title: 'Не найдено', message: 'Отчёт не найден или недоступен вашей роли.' });
  }
  const rows = reportRowsForUser(db, report.id, req.user);
  res.render('reports/view', {
    title: `Отчёт о поступлениях № ${report.id}`,
    report, rows,
    canEdit: req.user.role === 'finance',
    saved: req.query.saved === '1',
  });
});

reportsRouter.get('/reports/:id/excel', requireAuth, async (req, res) => {
  const db = getDb();
  const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id);
  if (!report || !canSeeReport(db, report, req.user)) {
    return res.status(404).render('error', { title: 'Не найдено', message: 'Отчёт не найден или недоступен вашей роли.' });
  }
  const rows = reportRowsForUser(db, report.id, req.user);
  const buffer = await exportReportToExcel(report, rows);
  logAction(req.user.id, 'report.export', `Отчёт #${report.id} выгружен в Excel`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition',
    `attachment; filename="receipts-report-${report.id}.xlsx"; filename*=UTF-8''${encodeURIComponent(`Отчёт о поступлениях №${report.id}.xlsx`)}`);
  res.send(buffer);
});

// Ручная корректировка строки (п. 7 ТЗ): «Одобрить и сохранить» → шаги 4–6 заново
reportsRouter.post('/reports/:id/rows/:rowId', requireAuth, async (req, res) => {
  if (req.user.role !== 'finance') {
    return res.status(403).render('error', { title: 'Доступ запрещён', message: 'Редактировать отчёт может только сотрудник фин.отдела.' });
  }
  const db = getDb();
  const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id);
  if (report?.status === 'public') {
    // опубликованный отчёт уже разнесён в «Приходы» и файл «Выписки» — правка запрещена
    return res.status(409).render('error', {
      title: 'Отчёт опубликован',
      message: 'Отчёт уже опубликован: «Приходы» и файл «Выписки» сформированы. Редактирование доступно только для отчётов с ошибками.',
    });
  }
  const row = db.prepare('SELECT * FROM report_rows WHERE id = ? AND report_id = ?')
    .get(req.params.rowId, req.params.id);
  if (!row) {
    return res.status(404).render('error', { title: 'Не найдено', message: 'Строка отчёта не найдена.' });
  }
  const b = req.body;
  db.prepare(
    `UPDATE report_rows SET date=?, department=?, counterparty=?, settlement_acc=?,
       account_number=?, head_name=?, pm_name=?, region=?, activity_type=?, amount=?
     WHERE id = ?`
  ).run(
    b.date || row.date, b.department || null, b.counterparty || null,
    b.settlement_acc || null, b.account_number || null, b.head_name || null,
    b.pm_name || null, b.region || null, b.activity_type || null,
    b.amount ? Number(b.amount) : null, row.id
  );
  reprocessRow(db, row.id);
  const status = await refreshReportStatus(db, Number(req.params.id));
  logAction(req.user.id, 'report.row.edit',
    `Отчёт #${req.params.id}, строка #${row.id} исправлена; статус отчёта: ${status}`);
  res.redirect(`/reports/${req.params.id}?saved=1`);
});
