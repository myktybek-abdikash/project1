// DDL всех таблиц. Выполняется идемпотентно при старте.
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  login         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name     TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('finance', 'pm', 'head', 'admin')),
  department_id INTEGER REFERENCES departments(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS departments (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  name             TEXT NOT NULL UNIQUE,
  search_in_report INTEGER NOT NULL DEFAULT 0  -- чекбокс «Искать данные в отчёте»
);

CREATE TABLE IF NOT EXISTS counterparties (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  name    TEXT NOT NULL,
  bin_iin TEXT NOT NULL UNIQUE
);

-- Справочник «Ответственные лица подразделений»
CREATE TABLE IF NOT EXISTS responsible_persons (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  pm_user_id      INTEGER NOT NULL REFERENCES users(id),
  counterparty_id INTEGER NOT NULL REFERENCES counterparties(id),
  region          TEXT NOT NULL,
  activity_type   TEXT NOT NULL,
  head_user_id    INTEGER NOT NULL REFERENCES users(id),
  -- определяется автоматически по подразделению выбранного ПМ
  department_id   INTEGER NOT NULL REFERENCES departments(id)
);

-- Справочник «Ставки удержаний»
CREATE TABLE IF NOT EXISTS withholding_rates (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  rate_percent    REAL NOT NULL,
  department_id   INTEGER NOT NULL REFERENCES departments(id),
  counterparty_id INTEGER NOT NULL REFERENCES counterparties(id),
  date_from       TEXT NOT NULL,  -- ISO YYYY-MM-DD
  date_to         TEXT NOT NULL,
  active          INTEGER NOT NULL DEFAULT 1
);

-- Транзакции по выпискам (раздел «Выписки — Транзакции по выпискам»)
CREATE TABLE IF NOT EXISTS statement_transactions (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  date            TEXT NOT NULL,            -- «Күні / Дата»
  correspondent   TEXT NOT NULL,            -- «Корреспондент»
  sender_bin_iin  TEXT NOT NULL,            -- «ИН отправителя»
  settlement_acc  TEXT NOT NULL,            -- «Расчетный счет»
  account_number  TEXT NOT NULL,            -- «Номер р/с»
  payment_purpose TEXT NOT NULL,            -- «Төлемнің мақсаты / Назначение платежа»
  debit           REAL NOT NULL DEFAULT 0,
  credit          REAL NOT NULL DEFAULT 0,
  processed       INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Отчёт о поступлениях
CREATE TABLE IF NOT EXISTS reports (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  report_date TEXT NOT NULL,                -- за какой день данные
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  -- draft: формируется; errors: есть красные/жёлтые строки, виден только фин.отделу;
  -- public: ошибок нет, доступен по ролям
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'errors', 'public'))
);

CREATE TABLE IF NOT EXISTS report_rows (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id       INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  transaction_id  INTEGER REFERENCES statement_transactions(id),
  date            TEXT NOT NULL,            -- 1. Дата
  department      TEXT,                     -- 2. Подразделение
  counterparty    TEXT,                     -- 3. Контрагент / Статья
  settlement_acc  TEXT,                     -- 4. Расчетный счет
  account_number  TEXT,                     -- 5. Номер р/с
  head_name       TEXT,                     -- 6. Руководитель
  pm_name         TEXT,                     -- 7. ПМ
  head_user_id    INTEGER REFERENCES users(id),  -- для ролевого доступа (не по ФИО)
  pm_user_id      INTEGER REFERENCES users(id),
  region          TEXT,                     -- 8. Регион
  activity_type   TEXT,                     -- 9. Вид деятельности
  amount          REAL,                     -- 10. Сумма
  rate_percent    REAL,                     -- 11. % удержания
  reserve         REAL,                     -- 12. Резерв
  amount_rest     REAL,                     -- 13. Сумма (Остаток)
  invoice_number  TEXT,                     -- извлечённый № счёт-фактуры/договора
  payment_purpose TEXT,                     -- для файла «Выписки» и разбора ошибок
  sender_bin_iin  TEXT,
  row_status      TEXT NOT NULL DEFAULT 'ok' CHECK (row_status IN ('ok', 'red', 'yellow')),
  error_reason    TEXT
);

-- Раздел «Приходы»
CREATE TABLE IF NOT EXISTS incomes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  department_id INTEGER NOT NULL REFERENCES departments(id),
  date          TEXT NOT NULL,
  amount        REAL NOT NULL,
  report_id     INTEGER REFERENCES reports(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Строки серверного файла «Выписки» (дублируются в data/Выписки.xlsx)
CREATE TABLE IF NOT EXISTS vypiski_rows (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  date            TEXT NOT NULL,      -- Дата
  customer        TEXT NOT NULL,      -- Заказчик
  amount          REAL NOT NULL,      -- Сумма
  payment_purpose TEXT NOT NULL,      -- Төлемнің мақсаты / Назначение платежа
  department      TEXT,               -- Подразделение
  settlement_acc  TEXT,               -- Расчётный счёт
  report_id       INTEGER REFERENCES reports(id),
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  message    TEXT NOT NULL,
  link       TEXT,
  is_read    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER,                 -- NULL для системных операций (планировщик)
  action     TEXT NOT NULL,
  details    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tx_date ON statement_transactions(date);
CREATE INDEX IF NOT EXISTS idx_rows_report ON report_rows(report_id);
CREATE INDEX IF NOT EXISTS idx_rates_lookup ON withholding_rates(department_id, counterparty_id, active);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read);
`;
