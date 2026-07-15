// Мок внешней системы Adempiere: реализует два групповых REST-эндпоинта из п. 8 ТЗ.
// Данные согласованы с демо-сидом (src/db/seed.js):
//   СФ-1001      → 75П (находится первым запросом)
//   S101-09/025  → 7П  (первым запросом НЕ находится, находится по № контракта)
//   INV-555      → 71П (сумма в отчёте о реализации 280000 ≠ 300000 в выписке → жёлтая)
//   ESF-777      → неизвестен (красная строка)
import express from 'express';

const app = express();
app.use(express.json());

const DEPT_BY_INVOICE = {
  'СФ-1001|971240001315': { departmentCode: '75П', counterparty: 'АО "KASPI BANK"' },
  'INV-555|333333333333': { departmentCode: '71П', counterparty: 'ТОО "Картел Логистика"' },
};

const DEPT_BY_CONTRACT = {
  'S101-09/025|123456789012': { departmentCode: '7П', counterparty: 'ТОО "Стройинвест KZ"' },
};

const SALES_REPORT = {
  'S101-09/025': {
    invoiceNumber: 'S101-09/025', departmentCode: '7П', pm: 'Артур Ким',
    amount: 518287.37, counterparty: 'ТОО "Стройинвест KZ"',
    region: 'Алматы', activityType: 'СМР',
  },
  'INV-555': {
    invoiceNumber: 'INV-555', departmentCode: '71П', pm: 'Дана Серикова',
    amount: 280000, counterparty: 'ТОО "Картел Логистика"',
    region: 'Чимкент, Туркестанская область', activityType: 'Транспортировка',
  },
};

// Запрос №1: подразделение по № счёт-фактуры + БИН/ИИН (+ сумма)
app.post('/api/department-by-invoice', (req, res) => {
  const items = Array.isArray(req.body) ? req.body : [];
  res.json(items.map((i) => {
    const hit = DEPT_BY_INVOICE[`${i.invoiceNumber}|${i.binIin}`];
    return {
      invoiceNumber: i.invoiceNumber,
      departmentCode: hit?.departmentCode ?? null,
      counterparty: hit?.counterparty ?? null,
      amount: i.amount,
    };
  }));
});

// Запрос №1 (повторный): подразделение по № контракта (Номер ДС) + БИН/ИИН
app.post('/api/department-by-contract', (req, res) => {
  const items = Array.isArray(req.body) ? req.body : [];
  res.json(items.map((i) => {
    const hit = DEPT_BY_CONTRACT[`${i.contractNumber}|${i.binIin}`];
    return {
      contractNumber: i.contractNumber,
      departmentCode: hit?.departmentCode ?? null,
      counterparty: hit?.counterparty ?? null,
    };
  }));
});

// Запрос №2: отчёт о реализации — совпадение хотя бы по одному из номеров
app.post('/api/sales-report', (req, res) => {
  const items = Array.isArray(req.body) ? req.body : [];
  res.json(items.map((i) => {
    const hit = SALES_REPORT[i.value];
    if (!hit || (i.departmentCode && hit.departmentCode !== i.departmentCode)) {
      return { invoiceNumber: i.value, departmentCode: null, pm: null };
    }
    return hit;
  }));
});

const port = Number(process.env.PORT || 4100);
app.listen(port, () => console.log(`Мок Adempiere запущен: http://localhost:${port}`));
