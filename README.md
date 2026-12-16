# Snowflake x Sifted Bellevue

A small static site that re-arranges the [Sifted](https://eat.sifted.co) menu
for the Snowflake Bellevue office around **days** instead of stations.

Sifted publishes one URL per food station, each containing the whole week.
This site flips that mental model: pick a day, see every station's offering
for that day on a single page laid out like a fancy restaurant menu.

## How it works

1. A scheduled GitHub Action runs `scripts/ci-menu.mjs`, which fetches lunch
   and breakfast from the Sifted Bellevue portal API and writes a normalized
   `data/menu.json` grouped by day. On weekends it targets the upcoming week.
   Empty or partial scrapes fall back to the last good menu (deployed site or
   the committed `data/menu.json`) instead of wiping the site.
2. The static site (`index.html` + `styles.css` + `app.js`) loads
   `data/menu.json` and renders the selected day.
3. The Action publishes the site to GitHub Pages (skipped on scheduled runs
   when the menu hasn't changed) and commits the refreshed `data/menu.json`
   back to `main`, so pull before editing it locally.

### Schedule

GitHub's cron is best-effort: scheduled runs here regularly start 2–13 hours
late, and some are dropped. So the workflow runs many cheap slots instead of a
few precise ones: hourly on Sunday, every 30 minutes from Sunday ~4pm through
Monday ~10:40am PT, and a few times each Tue–Fri morning. It also runs on every
push to `main` and manually from the **Actions** tab via _Run workflow_.

GitHub disables scheduled workflows in public repos after 60 days without a
commit. The weekly menu commit (plus an empty keepalive commit after 30 quiet
days) prevents that. If it does get disabled, re-enable it from
**Actions → Scrape & Deploy → Enable workflow**.

### Guaranteed Monday 8am refresh (optional)

Manual/API dispatches start right away, unlike cron. To pin the refresh to
8am, point an external scheduler (e.g. [cron-job.org](https://cron-job.org))
at the workflow dispatch API every Monday at 7:45 and 8:00 America/Los_Angeles:

```
POST https://api.github.com/repos/sfc-gh-harkim/sifted-menu/actions/workflows/scrape-deploy.yml/dispatches
Authorization: Bearer <fine-grained PAT with Actions: read & write on this repo>
Accept: application/vnd.github+json
Body: {"ref":"main"}
```

## Local development

```bash
npm install
npm run scrape   # writes ./data/menu.json
npm run serve    # http://localhost:8080
```

## Stations

| Station        | Source                                                                 |
| -------------- | ---------------------------------------------------------------------- |
| Pure           | https://eat.sifted.co/meals/659a82e0-6f43-432e-acf9-af733a7e1ef6       |
| Rotating Plate | https://eat.sifted.co/meals/cdc9288e-8e59-43d9-a69d-404b8a936039       |
| Wok N' Tandoor | https://eat.sifted.co/meals/7b143ea2-0e69-4a54-95ff-e07383ee664d       |
| Wrap Culture   | https://eat.sifted.co/meals/15b2a5bb-da9f-43a9-808e-ffeb47ca040a       |
| Sweet Spot     | https://eat.sifted.co/meals/e9699fc9-3bc1-4d04-be64-68ae4865b39a       |

To add or change a station, edit the `STATIONS` array in
[`scripts/scrape.mjs`](./scripts/scrape.mjs).

## One-time setup

In the repo settings, set **Pages → Build and deployment → Source** to
**GitHub Actions**. The first push to `main` will then publish the site.

## Disclaimer

Not affiliated with Sifted. All menu content belongs to Sifted, LLC.
