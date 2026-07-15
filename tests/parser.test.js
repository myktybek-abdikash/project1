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
