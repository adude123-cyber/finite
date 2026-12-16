import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/rules.js';

const NY = 'America/New_York';

test('local parts and zoned round-trip, including DST days', () => {
  for (const day of ['2026-03-08', '2026-11-01', '2026-07-04']) {
    for (const min of [0, 90, 8 * 60, 18 * 60, 23 * 60 + 59]) {
      const t = R.zoned(day, min, NY);
      const l = R.local(t, NY);
      if (day === '2026-03-08' && min === 150) continue; // nonexistent 2:30am
      assert.equal(l.day, day);
      assert.equal(l.minutes, min);
    }
  }
});

test('lastDelivery / nextDelivery at 8:00 and 18:00 local', () => {
  const d = [480, 1080];
  const at = (iso) => new Date(iso);
  // 07:59 NY (EST, -5) → last delivery is yesterday 18:00
  assert.equal(R.lastDelivery(at('2026-12-15T12:59:00Z'), NY, d).toISOString(), '2026-12-14T23:00:00.000Z');
  // 08:00 exactly → today's 8:00
  assert.equal(R.lastDelivery(at('2026-12-15T13:00:00Z'), NY, d).toISOString(), '2026-12-15T13:00:00.000Z');
  assert.equal(R.nextDelivery(at('2026-12-15T13:00:00Z'), NY, d).toISOString(), '2026-12-15T23:00:00.000Z');
  // Tokyo has no DST
  assert.equal(R.lastDelivery(at('2026-06-01T00:00:00Z'), 'Asia/Tokyo', d).toISOString(), '2026-05-31T23:00:00.000Z');
});

test('delivery across DST spring-forward uses the new offset', () => {
  // March 8 2026: NY switches to EDT (-4). 18:00 local = 22:00Z.
  assert.equal(R.zoned('2026-03-08', 1080, NY).toISOString(), '2026-03-08T22:00:00.000Z');
  assert.equal(R.zoned('2026-03-07', 1080, NY).toISOString(), '2026-03-07T23:00:00.000Z');
});

test('bedtime wraps midnight', () => {
  const b = { start: 23 * 60, end: 6 * 60 };
  assert.equal(R.isBedtime(new Date('2026-12-15T04:30:00Z'), NY, b), true);  // 23:30
  assert.equal(R.isBedtime(new Date('2026-12-15T10:59:00Z'), NY, b), true);  // 05:59
  assert.equal(R.isBedtime(new Date('2026-12-15T11:00:00Z'), NY, b), false); // 06:00
  assert.equal(R.isBedtime(new Date('2026-12-15T11:00:00Z'), NY, null), false);
  assert.equal(R.bedtimeEnds(new Date('2026-12-16T04:30:00Z'), NY, b).toISOString(), '2026-12-16T11:00:00.000Z');
});

test('ratchet: stricter now, looser tomorrow', () => {
  assert.equal(R.isTighter('dailyLimit', 40, 20), true);
  assert.equal(R.isTighter('dailyLimit', 40, 60), false);
  assert.equal(R.isTighter('deliveries', [480, 1080], [1080]), true);
  assert.equal(R.isTighter('deliveries', [480, 1080], [480, 720, 1080]), false);
  assert.equal(R.isTighter('deliveries', [480, 1080], [420, 1080]), false);
  const b = { start: 1380, end: 360 };
  assert.equal(R.isTighter('bedtime', b, { start: 1320, end: 420 }), true);
  assert.equal(R.isTighter('bedtime', b, { start: 0, end: 360 }), false);
  assert.equal(R.isTighter('bedtime', b, null), false);
  assert.equal(R.isTighter('bedtime', null, b), true);
});

test('pending settings take effect on their day', () => {
  const pending = { dailyLimit: { value: 80, from: '2026-12-16' } };
  const before = R.effectiveSettings({ dailyLimit: 40 }, pending, new Date('2026-12-16T04:00:00Z'), NY); // Dec 15 23:00 local
  assert.equal(before.settings.dailyLimit, 40);
  assert.ok(before.pending.dailyLimit);
  const after = R.effectiveSettings({ dailyLimit: 40 }, pending, new Date('2026-12-16T05:01:00Z'), NY);
  assert.equal(after.settings.dailyLimit, 80);
  assert.deepEqual(after.pending, {});
});

test('setting validation', () => {
  assert.equal(R.validateSetting('deliveries', [480, 480]), false);
  assert.equal(R.validateSetting('deliveries', [480, 720, 1080, 1200]), false);
  assert.equal(R.validateSetting('dailyLimit', 0), false);
  assert.equal(R.validateSetting('bedtime', null), true);
});

test('time zone validation rejects missing values', () => {
  assert.equal(R.validTz(undefined), false);
  assert.equal(R.validTz(''), false);
  assert.equal(R.validTz('Not/AZone'), false);
  assert.equal(R.validTz('Europe/Lisbon'), true);
});
