// Вход приложения: Express + EJS + планировщик обработки выписок.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { config } from './config.js';
import { getDb } from './db/connection.js';
import { attachUser } from './middleware/auth.js';
import { auditMiddleware } from './middleware/audit.js';
import { startScheduler } from './services/scheduler.js';
import { authRouter } from './routes/auth.js';
import { reportsRouter } from './routes/reports.js';
import { statementsRouter } from './routes/statements.js';
import { dictionariesRouter } from './routes/dictionaries.js';
import { incomesRouter } from './routes/incomes.js';
import { notificationsRouter } from './routes/notifications.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.use(express.urlencoded({ extended: true, limit: '64kb', parameterLimit: 200 }));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use(attachUser);
  app.use(auditMiddleware);

  app.get('/', (req, res) => res.redirect(req.user ? '/reports' : '/login'));
  app.use(authRouter);
  app.use(reportsRouter);
  app.use(statementsRouter);
  app.use(dictionariesRouter);
  app.use(incomesRouter);
  app.use(notificationsRouter);

  app.use((req, res) => {
    res.status(404).render('error', { title: 'Не найдено', message: 'Страница не найдена.' });
  });
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err); // детали — только в серверный лог, клиенту не раскрываются
    res.status(500).render('error', { title: 'Ошибка', message: 'Внутренняя ошибка сервера. Обратитесь к администратору.' });
  });
  return app;
}

const isMain = process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) {
  getDb(); // инициализация схемы
  const app = createApp();
  app.listen(config.port, () => {
    console.log(`Финансовый модуль запущен: http://localhost:${config.port}`);
    console.log(`Adempiere: ${config.adempiereUrl}`);
  });
  startScheduler();
}
