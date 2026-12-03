// Pure logic for the status checker. No network, no file system, so the
// tests can drive it directly.

export const HEARTBEAT_MS = 6 * 60 * 60 * 1000;

// Decide whether one probe result counts as up.
export function isUp(check, result) {
  if (!result || result.error) return false;
  if (result.status !== (check.expectStatus ?? 200)) return false;
  if (check.expectJson) {
    if (!result.json || typeof result.json !== 'object') return false;
    for (const [key, value] of Object.entries(check.expectJson)) {
      if (result.json[key] !== value) return false;
    }
  }
  return true;
}

// Apply one round of results (map of check id -> boolean up) to the saved
// state and outage list. Returns new copies and whether anything changed.
export function applyResults({ checks, status, outages, results, now }) {
  const nowIso = new Date(now).toISOString();
  const nextStatus = {
    startedAt: status.startedAt ?? nowIso,
    checkedAt: nowIso,
    checks: { ...(status.checks ?? {}) },
  };
  const nextOutages = outages.map((o) => ({ ...o }));
  let changed = false;

  for (const check of checks) {
    const up = results[check.id] === true;
    const state = up ? 'up' : 'down';
    const previous = nextStatus.checks[check.id];

    if (!previous) {
      nextStatus.checks[check.id] = { state, since: nowIso };
      changed = true;
      if (!up) nextOutages.push({ check: check.id, start: nowIso, end: null });
      continue;
    }
    if (previous.state === state) continue;

    changed = true;
    nextStatus.checks[check.id] = { state, since: nowIso };
    if (!up) {
      nextOutages.push({ check: check.id, start: nowIso, end: null });
    } else {
      const open = nextOutages.findLast((o) => o.check === check.id && o.end === null);
      if (open) open.end = nowIso;
    }
  }

  // Drop checks that were removed from checks.json.
  for (const id of Object.keys(nextStatus.checks)) {
    if (!checks.some((c) => c.id === id)) {
      delete nextStatus.checks[id];
      changed = true;
    }
  }

  const lastSaved = status.checkedAt ? Date.parse(status.checkedAt) : 0;
  const heartbeatDue = now - lastSaved >= HEARTBEAT_MS;

  return { status: nextStatus, outages: nextOutages, changed, save: changed || heartbeatDue };
}

// Milliseconds of downtime for one check inside [dayStart, dayEnd).
export function downtimeInWindow(outages, checkId, dayStart, dayEnd, now) {
  let total = 0;
  for (const o of outages) {
    if (o.check !== checkId) continue;
    const start = Date.parse(o.start);
    const end = o.end ? Date.parse(o.end) : now;
    const from = Math.max(start, dayStart);
    const to = Math.min(end, dayEnd);
    if (to > from) total += to - from;
  }
  return total;
}
