import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractInvoiceNumber } from '../src/services/paymentPurposeParser.js';

test('извлекает номер после «№»', () => {
  assert.equal(extractInvoiceNumber('Предоплата к Договору № S101-09/025 от 19.02.2025 г.'), 'S101-09/025');
});

test('извлекает номер после «№» без пробела', () => {
  assert.equal(extractInvoiceNumber('Оплата по счету №СФ-1001 за услуги'), 'СФ-1001');
});

test('извлекает номер после «ЭСФ»', () => {
  assert.equal(extractInvoiceNumber('Оплата ЭСФ ESF-777 за электроэнергию'), 'ESF-777');
});

test('извлекает номер после «по счету»', () => {
  assert.equal(extractInvoiceNumber('Оплата по счету INV-555 за транспортные услуги'), 'INV-555');
});

test('извлекает номер после слова «номер»', () => {
  assert.equal(extractInvoiceNumber('Оплата, номер 12345, за товары'), '12345');
});

test('не находит маркер внутри слова («расчетного»)', () => {
  assert.equal(extractInvoiceNumber('Пополнение расчетного при отсутствии номерных маркеров'), null);
});

test('возвращает null, если номера нет', () => {
  assert.equal(extractInvoiceNumber('Пополнение оборотных средств'), null);
});

test('отбрасывает замыкающую пунктуацию', () => {
  assert.equal(extractInvoiceNumber('Оплата по счету №А-1, спасибо'), 'А-1');
});

test('пустая строка и null безопасны', () => {
  assert.equal(extractInvoiceNumber(''), null);
  assert.equal(extractInvoiceNumber(null), null);
});

// --- кейсы из адверсариального ревью ---

test('«счет-фактура» — часть маркера, номер берётся после «№»', () => {
  assert.equal(extractInvoiceNumber('Оплата по счет-фактуре №1458 от 05.07.2026 за услуги связи'), '1458');
  assert.equal(extractInvoiceNumber('Оплата счет-фактуры № 2201 от 30.06.2026, ТОО Аврора'), '2201');
  assert.equal(extractInvoiceNumber('Оплата по счету-фактуре № 88 от 01.07.2026'), '88');
});

test('маркер не находится внутри казахских слов («номері»)', () => {
  assert.equal(extractInvoiceNumber('Келісімшарт номері 4587 бойынша төлем, ҚҚС-сыз'), null);
  assert.equal(extractInvoiceNumber('Шот номері KZ4587 бойынша аванс төлемі'), null);
});

test('связующие слова после маркера пропускаются (значение должно содержать цифру)', () => {
  assert.equal(extractInvoiceNumber('Оплата по счету на оплату № 4587 от 01.07.2026'), '4587');
  assert.equal(extractInvoiceNumber('Оплата за услуги, номер счета 458 от 03.07.2026'), '458');
});

test('написание через «ё» распознаётся', () => {
  assert.equal(extractInvoiceNumber('Оплата по счёту 45-125 от 10.07.2026 за СМР'), '45-125');
});

test('висячий маркер в конце строки → null, а не «№»', () => {
  assert.equal(extractInvoiceNumber('Оплата по счету №'), null);
});
