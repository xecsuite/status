# XecSuite status

Public status page for the XecSuite web app and API.

A GitHub Actions workflow probes each service in `checks.json` every 5
minutes from GitHub's runners, outside our own hosting. A service counts as
down only when two probes, 20 seconds apart, both fail. The workflow commits
`data/status.json` and `data/outages.json` when a state changes, and at least
every 6 hours, then publishes `site/` to GitHub Pages.

This repository is public. Never put secrets, customer names, internal host
names or private addresses in it.

## Files

| Path | What it holds |
|---|---|
| `checks.json` | Services to probe: id, name, URL, expected HTTP status, optional JSON fields |
| `data/status.json` | Current state of each service and when it last changed (written by the workflow) |
| `data/outages.json` | Start and end of every outage (written by the workflow) |
| `data/notices.json` | Notices we write by hand: maintenance, incident updates |
| `site/` | The status page (HTML, CSS and a small script that reads the JSON files) and the changelog page |
| `scripts/` | The checker, its pure logic, and tests |

## Post a notice

Add an entry to `data/notices.json` and merge it to `main`. The page updates
within a few minutes.

```json
{
  "date": "2026-12-03T22:00:00Z",
  "title": "Scheduled maintenance",
  "status": "Completed",
  "body": "The API restarted for an update. Expect up to 2 minutes of errors."
}
```

## Add a changelog entry

The changelog is `site/changelog.html`, written by hand. Add a new
`<article class="release">` at the top of `<main>` with the release date and
one line per change a customer can see or that affects their data. Leave out
customer names, internal tools and features that are switched off. Merge to
`main`; the page updates within a few minutes.

## Add or change a check

Edit `checks.json`. `expectJson` lists fields the response body must contain,
for example `{ "status": "ok" }`. Run the tests before merging:

```sh
node --test scripts/status-core.test.mjs
```

## Setup (once)

1. Settings → Pages → Build and deployment → Source: **GitHub Actions**.
2. Optional custom domain: add a DNS record `status` CNAME `xecsuite.github.io`,
   then Settings → Pages → Custom domain: `status.xecsuite.com`, and tick
   Enforce HTTPS.
3. Run the workflow once by hand: Actions → Status check → Run workflow.

GitHub may start scheduled runs a few minutes late. It turns off scheduled
workflows in a repository with no activity for 60 days; the 6-hourly status
commit keeps this one active.
