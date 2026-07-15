# Архитектура

## Выбор стека

**Node.js 24 (JavaScript, ESM)** — выбран осознанно:

- Node уже установлен на целевой машине (Python и Docker отсутствуют) — проект запускается
  сразу, одной командой, без установки рантаймов.
- Встроенный модуль `node:sqlite` — база данных без нативных зависимостей и компиляции.
- Один язык для API, веб-интерфейса (SSR, EJS), планировщика (node-cron) и Excel (ExcelJS).
- Тесты на встроенном `node:test` — без дополнительных зависимостей.
- Тривиальная упаковка в Docker (`node:24-alpine`).

Зависимости: `express`, `ejs`, `exceljs`, `node-cron` — все pure-JS.

## Структура

```
project1/
├── src/
│   ├── server.js              # вход: Express + планировщик
│   ├── config.js              # порты, пути, ADEMPIERE_URL, время запуска
│   ├── db/
│   │   ├── connection.js      # node:sqlite, открытие/миграция
│   │   ├── schema.js          # DDL всех таблиц
│   │   └── seed.js            # демо-данные (включая ошибочные кейсы)
│   ├── services/
│   │   ├── paymentPurposeParser.js  # шаг 3: извлечение № из назначения платежа
│   │   ├── adempiereClient.js       # шаги 4–5: групповые REST-запросы
│   │   ├── withholdingRates.js      # шаг 6: действующая ставка на дату
│   │   ├── reportBuilder.js         # оркестрация шагов 2–7
│   │   ├── businessDays.js          # предыдущий рабочий день (пн → пт+сб+вс)
│   │   ├── excelExport.js           # выгрузка отчёта в .xlsx
│   │   ├── vypiskiFile.js           # серверный файл «Выписки» (.xlsx)
│   │   └── scheduler.js             # cron 10:00
│   ├── middleware/
│   │   ├── auth.js            # сессии, requireRole
│   │   └── audit.js           # аудит-лог действий
│   ├── routes/                # auth, reports, dictionaries, statements, incomes, notifications
│   └── views/                 # EJS-шаблоны
├── public/                    # CSS
├── mock-adempiere/server.js   # мок внешней системы Adempiere (отдельный порт/контейнер)
├── tests/                     # node:test
├── data/                      # runtime: finance.db, Выписки.xlsx (в .gitignore)
├── Dockerfile
└── docker-compose.yml         # app + mock-adempiere
```

## Модель данных

- `users` — пользователи (роль: finance / pm / head / admin), пароль (scrypt).
- `departments` — справочник подразделений (+ чекбокс `search_in_report`).
- `counterparties` — контрагенты (название, БИН/ИИН).
- `responsible_persons` — справочник ответственных лиц (ПМ, контрагент, регион,
  вид деятельности, руководитель, подразделение — автоматически по ПМ).
- `withholding_rates` — ставки удержаний (%, подразделение, контрагент, дата с/по, активна).
- `statement_transactions` — транзакции по выпискам (дата, корреспондент, ИН отправителя,
  расчётный счёт, номер р/с, назначение платежа, дебет, кредит).
- `reports` / `report_rows` — отчёт о поступлениях и строки (13 колонок ТЗ +
  `row_status`: ok | red | yellow, `error_reason`).
- `incomes` — раздел «Приходы» (подразделение, сумма, дата, источник).
- `vypiski_rows` — строки серверного файла «Выписки» (+ дублируются в data/Выписки.xlsx).
- `notifications` — уведомления в личный кабинет.
- `audit_log` — все действия с timestamp и ID пользователя.

## Поток обработки (reportBuilder)

```
statement_transactions (кредит > 0, за предыдущий рабочий день)
  → parsePaymentPurpose()             // не найден номер → RED
  → adempiere.lookupDepartments([...])// групповой; fallback по № контракта → RED если пусто
  → чекбокс департамента search_in_report?
      false → responsible_persons     // руководитель, ПМ, регион, вид деятельности
      true  → adempiere.lookupSalesReport([...]) // пусто → RED
              + сверка сумм по счёт-фактуре      // не сошлось → YELLOW
              + руководитель из responsible_persons (контрагент+регион+вид+ПМ)
  → withholding_rates (активная на дату) → резерв, остаток
  → строк с ошибками нет? → incomes (+остаток), vypiski_rows + файл, статус public
                    есть → статус errors, уведомление фин.отделу
```

Редактирование строки фин.отделом → «Одобрить и сохранить» → пересчёт шагов 4–6 для отчёта.

## Роли в интерфейсе

| Раздел | finance | pm | head | admin |
|--------|---------|----|------|-------|
| Отчёты о поступлениях | все + ред. + Excel | свои + Excel | свои + Excel | все |
| Выписки | ✓ | — | — | ✓ |
| Приходы | ✓ | — | — | ✓ |
| Справочники | ставки | — | — | все |
| Аудит-лог | — | — | — | ✓ |

## Демо-режим

`seed.js` создаёт демо-пользователей (пароль у всех: `demo`), справочники, выписки за
«вчера» (динамически) с кейсами: успешные строки, строка без номера в назначении платежа
(красная), номер без данных в Adempiere (красная), расхождение сумм (жёлтая).
Мок Adempiere отвечает данными, согласованными с сидом.
