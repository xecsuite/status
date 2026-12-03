import { downtimeInWindow } from './status-core.mjs';

const DAY_MS = 86_400_000;
const DAYS = 90;
const STALE_MS = 12 * 60 * 60 * 1000;

async function load(path, fallback) {
  try {
    const response = await fetch(`${path}?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) return fallback;
    return await response.json();
  } catch {
    return fallback;
  }
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const child of children) node.append(child);
  return node;
}

const fmtTime = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const fmtDay = (ms) => new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' });

function duration(ms) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min`;
}

function dayBars(check, outages, startedAt, now) {
  const todayStart = Math.floor(now / DAY_MS) * DAY_MS;
  const bars = [];
  let watched = 0;
  let down = 0;
  for (let i = DAYS - 1; i >= 0; i -= 1) {
    const dayStart = todayStart - i * DAY_MS;
    const from = Math.max(dayStart, startedAt);
    const to = Math.min(dayStart + DAY_MS, now);
    if (to <= from) {
      bars.push({ day: dayStart, level: 'none', label: 'No data' });
      continue;
    }
    const lost = downtimeInWindow(outages, check.id, from, to, now);
    watched += to - from;
    down += lost;
    const level = lost === 0 ? 'up' : lost < 30 * 60_000 ? 'partial' : 'down';
    const label = lost === 0 ? 'No downtime' : `Down ${duration(lost)}`;
    bars.push({ day: dayStart, level, label });
  }
  const uptime = watched > 0 ? (100 * (watched - down)) / watched : null;
  return { bars, uptime };
}

function render({ checks, status, outages, notices }) {
  const now = Date.now();
  const startedAt = status.startedAt ? Date.parse(status.startedAt) : now;
  const banner = document.getElementById('overall-title');
  const savedAt = status.checkedAt ? Date.parse(status.checkedAt) : 0;
  const states = checks.map((c) => status.checks?.[c.id]?.state ?? 'unknown');

  let state = 'up';
  let text = 'All systems operational';
  if (!savedAt || now - savedAt > STALE_MS) {
    state = 'unknown';
    text = 'Status unknown: the checks have not reported recently';
  } else if (states.includes('down')) {
    state = 'down';
    text = states.every((s) => s === 'down') ? 'Major outage' : 'Some services are down';
  }
  banner.dataset.state = state;
  banner.textContent = text;
  document.getElementById('updated').textContent = savedAt ? `Last update: ${fmtTime(status.checkedAt)}` : '';

  const list = document.getElementById('services');
  list.replaceChildren();
  for (const check of checks) {
    const current = status.checks?.[check.id];
    const { bars, uptime } = dayBars(check, outages, startedAt, now);
    const stateText = current?.state === 'down' ? 'Down' : current?.state === 'up' ? 'Operational' : 'Unknown';
    const strip = el('div', { class: 'bars', role: 'img', 'aria-label': `${check.name}: daily history for ${DAYS} days` });
    for (const bar of bars) {
      strip.append(el('span', { class: `bar ${bar.level}`, title: `${fmtDay(bar.day)}: ${bar.label}` }));
    }
    list.append(
      el('li', { class: 'service' },
        el('div', { class: 'row' },
          el('h3', {}, check.name),
          el('span', { class: `pill ${current?.state ?? 'unknown'}` }, stateText)),
        strip,
        el('p', { class: 'meta' }, uptime === null ? 'No data yet' : `${uptime.toFixed(2)}% uptime`)),
    );
  }

  const noticeList = document.getElementById('notices');
  noticeList.replaceChildren();
  const sorted = [...notices].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  if (sorted.length === 0) noticeList.append(el('li', { class: 'meta' }, 'No notices.'));
  for (const n of sorted.slice(0, 20)) {
    noticeList.append(
      el('li', { class: 'notice' },
        el('h3', {}, n.title),
        el('p', { class: 'meta' }, `${fmtTime(n.date)}${n.status ? ` · ${n.status}` : ''}`),
        el('p', {}, n.body ?? '')),
    );
  }

  const outageList = document.getElementById('outages');
  outageList.replaceChildren();
  const names = Object.fromEntries(checks.map((c) => [c.id, c.name]));
  const recent = outages
    .filter((o) => names[o.check] && (o.end ? Date.parse(o.end) : now) > now - DAYS * DAY_MS)
    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  if (recent.length === 0) outageList.append(el('li', { class: 'meta' }, `No outages in the last ${DAYS} days.`));
  for (const o of recent.slice(0, 30)) {
    const end = o.end ? Date.parse(o.end) : now;
    const tail = o.end ? `for ${duration(end - Date.parse(o.start))}` : 'ongoing';
    outageList.append(el('li', {}, `${names[o.check]}: down from ${fmtTime(o.start)}, ${tail}`));
  }
}

const [checks, status, outages, notices] = await Promise.all([
  load('checks.json', []),
  load('data/status.json', {}),
  load('data/outages.json', []),
  load('data/notices.json', []),
]);
render({ checks, status, outages, notices });
