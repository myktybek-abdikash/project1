import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previousBusinessDays, toIsoDate, formatRu } from '../src/services/businessDays.js';

test('вторник → понедельник', () => {
  // 2026-07-14 — вторник
  assert.deepEqual(previousBusinessDays(new Date(2026, 6, 14)), ['2026-07-13']);
});

test('понедельник → пятница, суббота, воскресенье', () => {
  // 2026-07-13 — понедельник
  assert.deepEqual(previousBusinessDays(new Date(2026, 6, 13)),
    ['2026-07-10', '2026-07-11', '2026-07-12']);
});

test('среда → вторник', () => {
  assert.deepEqual(previousBusinessDays(new Date(2026, 6, 15)), ['2026-07-14']);
});

test('toIsoDate и formatRu', () => {
  assert.equal(toIsoDate(new Date(2025, 9, 21)), '2025-10-21');
  assert.equal(formatRu('2025-10-21'), '21.10.2025');
});
