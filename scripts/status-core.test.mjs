import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyResults, downtimeInWindow, isUp, HEARTBEAT_MS } from './status-core.mjs';

const checks = [
  { id: 'web', name: 'Web app', url: 'https://example.test/', expectStatus: 200 },
  { id: 'api', name: 'API', url: 'https://example.test/healthz', expectStatus: 200, expectJson: { status: 'ok' } },
];
const T0 = Date.parse('2026-12-03T00:00:00Z');

test('isUp needs the expected status and JSON fields', () => {
  assert.equal(isUp(checks[0], { status: 200 }), true);
  assert.equal(isUp(checks[0], { status: 503 }), false);
  assert.equal(isUp(checks[0], { error: 'TimeoutError' }), false);
  assert.equal(isUp(checks[1], { status: 200, json: { status: 'ok' } }), true);
  assert.equal(isUp(checks[1], { status: 200, json: { status: 'degraded' } }), false);
  assert.equal(isUp(checks[1], { status: 200, json: null }), false);
});

test('first run records every check and saves', () => {
  const r = applyResults({ checks, status: {}, outages: [], results: { web: true, api: false }, now: T0 });
  assert.equal(r.save, true);
  assert.equal(r.status.checks.web.state, 'up');
  assert.equal(r.status.checks.api.state, 'down');
  assert.deepEqual(r.outages, [{ check: 'api', start: '2026-12-03T00:00:00.000Z', end: null }]);
});

test('no change and a fresh save means nothing to commit', () => {
  const first = applyResults({ checks, status: {}, outages: [], results: { web: true, api: true }, now: T0 });
  const r = applyResults({ ...first, checks, results: { web: true, api: true }, now: T0 + 5 * 60_000 });
  assert.equal(r.changed, false);
  assert.equal(r.save, false);
});

test('a heartbeat save happens after six hours without changes', () => {
  const first = applyResults({ checks, status: {}, outages: [], results: { web: true, api: true }, now: T0 });
  const r = applyResults({ ...first, checks, results: { web: true, api: true }, now: T0 + HEARTBEAT_MS });
  assert.equal(r.changed, false);
  assert.equal(r.save, true);
});

test('down then up opens and closes one outage', () => {
  const a = applyResults({ checks, status: {}, outages: [], results: { web: true, api: true }, now: T0 });
  const b = applyResults({ ...a, checks, results: { web: false, api: true }, now: T0 + 600_000 });
  assert.equal(b.changed, true);
  assert.equal(b.outages.length, 1);
  assert.equal(b.outages[0].end, null);
  const c = applyResults({ ...b, checks, results: { web: true, api: true }, now: T0 + 1_200_000 });
  assert.equal(c.outages[0].end, '2026-12-03T00:20:00.000Z');
  assert.equal(c.status.checks.web.state, 'up');
  assert.equal(a.outages.length, 0, 'inputs are not changed');
});

test('a check removed from checks.json is dropped', () => {
  const a = applyResults({ checks, status: {}, outages: [], results: { web: true, api: true }, now: T0 });
  const r = applyResults({ ...a, checks: [checks[0]], results: { web: true }, now: T0 + 60_000 });
  assert.equal(r.changed, true);
  assert.equal(r.status.checks.api, undefined);
});

test('downtime is clipped to the day window and open outages run to now', () => {
  const outages = [
    { check: 'web', start: '2026-12-02T23:50:00Z', end: '2026-12-03T00:10:00Z' },
    { check: 'web', start: '2026-12-03T12:00:00Z', end: null },
    { check: 'api', start: '2026-12-03T01:00:00Z', end: '2026-12-03T02:00:00Z' },
  ];
  const day = T0;
  const now = Date.parse('2026-12-03T12:30:00Z');
  assert.equal(downtimeInWindow(outages, 'web', day, day + 86_400_000, now), 40 * 60_000);
  assert.equal(downtimeInWindow(outages, 'api', day, day + 86_400_000, now), 60 * 60_000);
});
