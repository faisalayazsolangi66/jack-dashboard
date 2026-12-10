# Jack's Dashboard

One page, everything in one place — for Faisal Ayaz Solangi, checked from his
phone. It shows:

- **YouTube** — Faisal Codes AI and Family Verdict: subscribers (progress to
  1,000), total views, watch time (progress to 4,000 hours), views in the
  last 48h, latest videos with views, monetization status.
- **Facebook** — all 11 pages in the Reels plan: followers, reels posted,
  latest reel link, monetization status.
- **Jobs** — full-time remote job search: applications logged, InMail credits
  left, Sales Navigator leads, latest applications, decisions waiting on Jack.
- **LinkedIn** — latest personal + company posts, InMails sent (job +
  business), replies.
- **Activity feed** — the latest events across everything, newest first.

Every section shows when it was last updated. Big numbers, clean cards, dark
design, made for a phone screen first.

## How it works

- Data lives in MongoDB (`metrics` collection, one document per entity, plus
  a `snapshots` collection with one document per entity per day for history).
- The page is server-rendered from MongoDB. If MongoDB is unreachable or
  empty, it renders from `data/seed.json` instead and shows a clear
  "Data may be stale" note — never a blank error page.
- `GET /api/stats` returns the same data as JSON.

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in your own MONGODB_URI (see below)
npm run dev                  # http://localhost:3000
```

Without `MONGODB_URI` the app still runs — it shows the seed data.

## Environment variables

| Variable | Where it comes from |
|---|---|
| `MONGODB_URI` | MongoDB Atlas connection string (Database → Connect → Drivers). Set it in `.env.local` locally and in the Vercel project settings when deployed. Never commit it. |

## Seed the database

```bash
npm run seed        # loads data/seed.json into MongoDB
npm run seed:dry    # shows what would be written, writes nothing
```

`data/seed.json` holds the real numbers as of 2026-12-10 (verified in
YouTube Studio, the Facebook pages, and the local logs). Unknown values
are `null` and the UI shows "—" — nothing is invented.

## The hourly updater

`scripts/update-dashboard.mjs` runs on the VM (hourly cron) and keeps the
dashboard fresh without a browser:

```bash
npm run update        # parse logs + upsert into MongoDB
npm run update:dry    # parse logs + print the plan, write nothing
```

It reads these local logs (no browser, no API keys):

| Log | What it updates |
|---|---|
| `facebook-reels/hidden_files/reels-log.md` | Reels posted per page + latest reel (rows whose Status says Posted/Live; a reel link in the Status is kept). **Tip:** after posting, set the row's Status to `Posted — <reel link>` so the count and link update. |
| `goals/faisal-codes-ai-youtube-channel/hidden_files/shorts-log.md` | Shorts count + latest Shorts. |
| `goals/faisal-codes-ai-youtube-channel/hidden_files/long-videos-log.md` | Long video count. |
| `goals/family-verdict-youtube-channel/hidden_files/videos-log.md` | Video count + latest videos + total views. |
| `goals/full-time-remote-job-search/hidden_files/linkedin-posts/log.md` | Latest personal + company post, total posts, posts this week. |
| `.../hidden_files/inmail-log.md` | InMail credits left, job InMails sent. |
| `.../hidden_files/business-outreach-log.md` | Business InMails sent, replies. |

It also rebuilds the activity feed from the freshest dated items.

**What it deliberately does NOT overwrite** (these need a browser/Studio
check, not a log file): YouTube subscriber / view / watch-hour totals,
job application totals (those live in the Google Sheet tracker), and
Facebook follower counts. Those numbers are updated by the daily routines
that check them, and the updater leaves them alone. If a log file is
missing or unparsable, that source is skipped and the run continues.

Without `MONGODB_URI` the updater still parses the logs and prints the
plan, then exits 0 without writing.

## Deploy on Vercel

1. Push this repo to GitHub (already at
   https://github.com/faisalayazsolangi66/jack-dashboard).
2. In Vercel: **Add New → Project → Import** the repo.
3. Framework preset: **Next.js**. No build settings to change
   (`npm run build`, output is automatic).
4. Environment variable: add `MONGODB_URI` (same Atlas string) for
   Production.
5. Deploy. Then run `npm run seed` once from the VM so the database has
   data (or set `MONGODB_URI` locally and run it).

## Tech

Next.js 15 (App Router, JavaScript) + Tailwind CSS + the official
`mongodb` driver. No other backend — the page and the API route read
MongoDB directly.
