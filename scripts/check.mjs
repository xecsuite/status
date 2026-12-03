// Probe every check in checks.json, update data/status.json and
// data/outages.json, and tell the workflow whether to commit.
// A check counts as down only when two probes, RETRY_DELAY_MS apart, both fail.
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { applyResults, isUp } from './status-core.mjs';

const TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = Number(process.env.RETRY_DELAY_MS ?? 20_000);

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function probe(check) {
  try {
    const response = await fetch(check.url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'user-agent': 'xecsuite-status-check' },
    });
    let json = null;
    if (check.expectJson) {
      try {
        json = await response.json();
      } catch {
        json = null;
      }
    } else {
      await response.arrayBuffer();
    }
    return { status: response.status, json };
  } catch (error) {
    return { error: error.name };
  }
}

async function probeWithRetry(check) {
  const first = await probe(check);
  if (isUp(check, first)) return { up: true, detail: first };
  await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  const second = await probe(check);
  return { up: isUp(check, second), detail: second };
}

const checks = await readJson('checks.json', []);
const status = await readJson('data/status.json', {});
const outages = await readJson('data/outages.json', []);

const probes = await Promise.all(checks.map(async (c) => [c, await probeWithRetry(c)]));
const results = {};
for (const [check, { up, detail }] of probes) {
  results[check.id] = up;
  const shown = detail.error ? `error ${detail.error}` : `HTTP ${detail.status}`;
  console.log(`${check.id}: ${up ? 'up' : 'DOWN'} (${shown})`);
}

const next = applyResults({ checks, status, outages, results, now: Date.now() });
if (next.save) {
  await writeFile('data/status.json', `${JSON.stringify(next.status, null, 2)}\n`);
  await writeFile('data/outages.json', `${JSON.stringify(next.outages, null, 2)}\n`);
}
console.log(`changed=${next.changed} save=${next.save}`);
if (process.env.GITHUB_OUTPUT) {
  await appendFile(process.env.GITHUB_OUTPUT, `save=${next.save}\nchanged=${next.changed}\n`);
}
