// Hourly updater for Jack's dashboard.
// Reads the LOCAL logs (no browser, no API keys) and upserts the fresh
// numbers into MongoDB (metrics collection + one snapshot per entity per day).
//
// What it reads (all paths under the workspace on this machine):
//   facebook-reels/hidden_files/reels-log.md
//       -> reels posted per page (rows whose Status says Posted/Live),
//          latest reel hook/date/duration per page.
//   goals/faisal-codes-ai-youtube-channel/hidden_files/shorts-log.md
//       -> Shorts count + latest Shorts (title/date/link).
//   goals/faisal-codes-ai-youtube-channel/hidden_files/long-videos-log.md
//       -> long video count + latest long videos (title/date/link).
//   goals/family-verdict-youtube-channel/hidden_files/videos-log.md
//       -> video count + latest videos (title/date/link/views).
//   goals/full-time-remote-job-search/hidden_files/linkedin-posts/log.md
//       -> latest personal + company post, total posts, posts this week.
//   goals/full-time-remote-job-search/hidden_files/inmail-log.md
//       -> InMail credits left, job InMails sent.
//   goals/full-time-remote-job-search/hidden_files/business-outreach-log.md
//       -> business InMails sent, replies.
//   It also rebuilds the activity feed from the freshest dated items above.
//
// What it CANNOT read (no credentials in this script):
//   - YouTube subscriber / view / watch-hour totals — those come from
//     YouTube Studio checks (daily-youtube-stats). The updater never
//     overwrites them; it only updates the video lists and counts.
//   - Job application totals — those live in the Google Sheet tracker.
//     The updater never overwrites them; it only updates InMail credits.
//   - Facebook follower counts — those come from page checks; the updater
//     never overwrites them; it only updates reels posted / latest reel.
// If a source file is missing or unparsable, that source is SKIPPED and the
// run continues — one bad log never blocks the rest.
//
// Usage:
//   node scripts/update-dashboard.mjs            (needs MONGODB_URI)
//   node scripts/update-dashboard.mjs --dry-run  (parses logs, prints the
//                                                  update plan, writes nothing)
// Without MONGODB_URI it parses the logs, prints the plan, and exits 0
// without writing (so an hourly cron never fails just because the DB
// is not configured yet).
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { MongoClient } from "mongodb";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const DRY = process.argv.includes("--dry-run");
const HOME = process.env.HOME || "/home/hatch";
const WS = path.join(HOME, "workspace");

function loadEnvFile(file) {
  try {
    const text = fs.readFileSync(file, "utf8");
    for (const line of text.split("\n")) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch { /* no .env.local — fine */ }
}
loadEnvFile(path.join(ROOT, ".env.local"));
loadEnvFile(path.join(ROOT, ".env"));

function readFile(p) {
  return fs.readFileSync(p, "utf8");
}

function parseTableRows(text) {
  // Returns array of cell arrays for markdown table rows (skips header/separator).
  const rows = [];
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t.startsWith("|")) continue;
    const cells = t.split("|").slice(1, -1).map((c) => c.trim());
    if (cells.length < 2) continue;
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue; // separator row
    if (cells[0].toLowerCase() === "#" || cells[0].toLowerCase() === "date") continue; // header row
    rows.push(cells);
  }
  return rows;
}

const updates = {}; // "source:key" -> { $set: {...} } partial data updates
const events = [];  // activity feed items {date, time, source, text}
const skipped = [];

function setData(source, key, patch) {
  const id = `${source}:${key}`;
  updates[id] = updates[id] || { source, key, data: {} };
  Object.assign(updates[id].data, patch);
  updates[id].updatedAt = new Date().toISOString();
}

function addEvent(date, time, source, text) {
  if (!date) return;
  events.push({ date, time: time || "", source, text });
}

// ---------- 1. Facebook reels ----------
try {
  const text = readFile(path.join(WS, "facebook-reels/hidden_files/reels-log.md"));
  const rows = parseTableRows(text);
  const pageKeys = {
    "Horror Stories": "horror-stories",
    "Jane Leonson": "jane-leonson",
    "Sea Ships Life Survival": "sea-ships-life-survival",
    MindVault: "mindvault",
    "Box Series Daily": "box-series-daily",
    "Felix Exconde": "felix-exconde",
  };
  const perPage = {};
  for (const r of rows) {
    const [date, pageRaw, hook, , duration, status] = r;
    const page = pageRaw.replace(/\s*\(SAMPLE[^)]*\)/i, "").trim();
    const key = pageKeys[page];
    if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (/SAMPLE/i.test(pageRaw)) continue; // samples are not posted reels
    // A row counts as posted only when Status says Posted/Live (not merely
    // "ready to post"). If the Status carries a reel link, keep it.
    const posted = /posted|live/i.test(status || "");
    const linkMatch = (status || "").match(/https?:\/\/\S+/);
    const entry = (perPage[key] = perPage[key] || { posted: 0, latest: null });
    if (posted) {
      entry.posted += 1;
      entry.latest = { title: hook, date, durationSec: parseFloat(duration) || null, url: linkMatch ? linkMatch[0] : null };
      addEvent(date, "", "Facebook", `Reel posted on ${page} — “${hook}”`);
    }
  }
  for (const [key, e] of Object.entries(perPage)) {
    // Only overwrite reelsPosted when the log actually shows posted rows;
    // otherwise keep the existing DB value (log status may lag the sheet).
    if (e.posted > 0) setData("facebook", key, { reelsPosted: e.posted });
    if (e.latest) setData("facebook", key, { latestReel: e.latest });
  }
  const postedPages = Object.values(perPage).filter((e) => e.posted > 0).length;
  console.log(`OK facebook: ${rows.length} log rows parsed, ${postedPages} pages with posted reels`);
} catch (err) {
  skipped.push(`facebook reels-log: ${err.message}`);
}

// ---------- 2. Faisal Codes AI Shorts ----------
let shortsLatest = [];
try {
  const text = readFile(path.join(WS, "goals/faisal-codes-ai-youtube-channel/hidden_files/shorts-log.md"));
  const rows = parseTableRows(text);
  const live = rows.filter((r) => /live/i.test(r[4] || "") && /^\d{4}-\d{2}-\d{2}$/.test(r[1]));
  shortsLatest = live
    .slice(-5)
    .reverse()
    .map((r) => ({ title: r[2], kind: `Short #${r[0]}`, date: r[1], views: null, url: r[3] }));
  setData("youtube", "faisal-codes-ai", { shortsCount: live.length });
  for (const s of shortsLatest) addEvent(s.date, "", "YouTube", `Short #${s.kind.replace("Short #", "")} live — “${s.title}”`);
  console.log(`OK youtube shorts: ${live.length} live Shorts`);
} catch (err) {
  skipped.push(`faisal shorts-log: ${err.message}`);
}

// ---------- 3. Faisal Codes AI long videos ----------
try {
  const text = readFile(path.join(WS, "goals/faisal-codes-ai-youtube-channel/hidden_files/long-videos-log.md"));
  let rows = parseTableRows(text);
  // Titles contain " | " (e.g. "... (Full Tutorial) | Next.js, Laravel & MERN"),
  // which splits into extra cells — merge the middle cells back into the title.
  rows = rows.map((r) => {
    if (r.length <= 5) return r;
    return [r[0], r[1], r.slice(2, -2).join(" | "), r[r.length - 2], r[r.length - 1]];
  });
  const live = rows.filter((r) => /live/i.test(r[4] || "") && /^\d{4}-\d{2}-\d{2}$/.test(r[1]));
  const latest = live
    .slice(-3)
    .reverse()
    .map((r) => ({ title: r[2], kind: `Long video #${r[0]}`, date: r[1], views: null, url: r[3] }));
  setData("youtube", "faisal-codes-ai", { longVideosCount: live.length });
  for (const v of latest) addEvent(v.date, "", "YouTube", `Long video live — “${v.title}”`);
  console.log(`OK youtube long videos: ${live.length} live long videos`);
} catch (err) {
  skipped.push(`faisal long-videos-log: ${err.message}`);
}

// ---------- 4. Family Verdict ----------
try {
  const text = readFile(path.join(WS, "goals/family-verdict-youtube-channel/hidden_files/videos-log.md"));
  const rows = parseTableRows(text);
  // Views cell looks like "2 (as of 2026-12-10 16:53 PKT)" — take the leading
  // number only, not the digits inside the parenthetical date.
  const leadingViews = (cell) => {
    const m = (cell || "").trim().match(/^\d+/);
    return m ? parseInt(m[0], 10) : 0;
  };
  const live = rows.filter((r) => /live/i.test(r[4] || "") && /^\d{4}-\d{2}-\d{2}$/.test(r[1]));
  const latest = live
    .slice(-5)
    .reverse()
    .map((r) => ({
      title: r[2],
      kind: `Video #${r[0]}`,
      date: r[1],
      views: leadingViews(r[7]) || null,
      url: r[5],
    }));
  const totalViews = live.reduce((s, r) => s + leadingViews(r[7]), 0);
  setData("youtube", "family-verdict", { longVideosCount: live.length, latestVideos: latest, totalViews });
  for (const v of latest) addEvent(v.date, "", "YouTube", `Family Verdict video #${v.kind.replace("Video #", "")} live — “${v.title}”`);
  console.log(`OK family verdict: ${live.length} live videos, ${totalViews} views in log`);
} catch (err) {
  skipped.push(`family verdict videos-log: ${err.message}`);
}

// ---------- 5. LinkedIn posts ----------
try {
  const text = readFile(path.join(WS, "goals/full-time-remote-job-search/hidden_files/linkedin-posts/log.md"));
  const rows = parseTableRows(text).filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r[0]) && r[3] && r[3].startsWith("http"));
  const withLinks = rows.filter((r) => /published/i.test(r[4] || ""));
  const personal = withLinks.filter((r) => r[1] === "Personal").slice(-1)[0];
  const company = withLinks.filter((r) => r[1] === "Company").slice(-1)[0];
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const thisWeek = withLinks.filter((r) => r[0] >= weekAgo).length;
  const patch = { postsTotal: withLinks.length, postsThisWeek: thisWeek };
  if (personal) patch.latestPersonal = { date: personal[0], title: personal[2], url: personal[3] };
  if (company) patch.latestCompany = { date: company[0], title: company[2], url: company[3] };
  setData("linkedin", "summary", patch);
  if (personal) addEvent(personal[0], "", "LinkedIn", `Personal post published — “${personal[2]}”`);
  if (company) addEvent(company[0], "", "LinkedIn", `Company post published — “${company[2]}”`);
  console.log(`OK linkedin posts: ${withLinks.length} published, ${thisWeek} this week`);
} catch (err) {
  skipped.push(`linkedin posts log: ${err.message}`);
}

// ---------- 6. InMails ----------
try {
  const jobText = readFile(path.join(WS, "goals/full-time-remote-job-search/hidden_files/inmail-log.md"));
  const credits = [...jobText.matchAll(/Credits left:\s*(\d+)/g)].pop();
  const jobSent = (jobText.match(/^-\s*\d{4}-\d{2}-\d{2}.*— InMail,/gm) || []).length;
  const jobPatch = {};
  if (credits) jobPatch.inmailCreditsLeft = parseInt(credits[1], 10);
  if (Object.keys(jobPatch).length) setData("jobs", "summary", jobPatch);
  // Latest job InMail lines -> activity events (only real InMails, not DMs)
  for (const line of jobText.split("\n")) {
    if (!/InMail,/.test(line)) continue;
    const m = line.match(/^-\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})[^—]*—\s*([^(]+?)\s*\(/);
    if (m) addEvent(m[1], m[2], "LinkedIn", `Job InMail sent to ${m[3].trim()}`);
  }
  console.log(`OK job inmails: ${jobSent} sent, credits left ${credits ? credits[1] : "unknown"}`);

  const bizText = readFile(path.join(WS, "goals/full-time-remote-job-search/hidden_files/business-outreach-log.md"));
  const bizSent =
    (bizText.match(/^-\s*\d{4}-\d{2}-\d{2}.*— InMail,/gm) || []).length +
    (bizText.match(/— SENT \d{4}-\d{2}-\d{2}/g) || []).length;
  // Replies section only — stop at the next "## " heading (later sections
  // are "Sent (...)" lists, not replies).
  const repliesSection = (bizText.split(/## Replies/i)[1] || "").split(/\n## /)[0];
  const replies = (repliesSection.match(/^-\s*\d{4}-\d{2}-\d{2}/gm) || []).length;
  const liPatch = { inmails: { jobSent, businessSent: bizSent, totalSent: jobSent + bizSent, creditsLeft: credits ? parseInt(credits[1], 10) : null } };
  setData("linkedin", "summary", liPatch);
  for (const line of bizText.split("\n")) {
    if (!/InMail,/.test(line)) continue;
    const m = line.match(/^-\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})[^—]*—\s*([A-Za-z][^—(]*?)\s*—/);
    if (m) addEvent(m[1], m[2], "LinkedIn", `Business InMail sent to ${m[3].trim()}`);
  }
  console.log(`OK business outreach: ${bizSent} sent, ${replies} replies logged`);
} catch (err) {
  skipped.push(`inmail logs: ${err.message}`);
}

// ---------- 7. Activity feed (rebuild from freshest events) ----------
const seen = new Set();
const feed = events
  .filter((e) => {
    const k = `${e.date}|${e.source}|${e.text}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  })
  .sort((a, b) => (a.date + (a.time || "")) < (b.date + (b.time || "")) ? 1 : -1)
  .slice(0, 12);
if (feed.length) {
  updates["activity:feed"] = {
    source: "activity",
    key: "feed",
    data: { events: feed },
    updatedAt: new Date().toISOString(),
  };
}

// ---------- Report / write ----------
const ids = Object.keys(updates);
console.log(`\nUpdate plan: ${ids.length} metric documents to upsert`);
for (const id of ids) {
  console.log(`  ${id}: ${JSON.stringify(updates[id].data).slice(0, 220)}`);
}
if (skipped.length) console.log(`Skipped sources:\n  - ${skipped.join("\n  - ")}`);

if (DRY) {
  console.log("Dry run — nothing written.");
  process.exit(0);
}

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.log("MONGODB_URI is not set — parsed the logs but wrote nothing. Set it in .env.local to enable writes.");
  process.exit(0);
}

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
const today = new Date().toISOString().slice(0, 10);
try {
  await client.connect();
  const db = client.db("jack-dashboard");
  for (const id of ids) {
    const u = updates[id];
    // Partial merge: only the fields the logs know about are $set inside data.
    const dataSet = {};
    for (const [k, v] of Object.entries(u.data)) dataSet[`data.${k}`] = v;
    // longVideosLatest is a helper for the page to merge; store it inside data too.
    await db.collection("metrics").updateOne(
      { source: u.source, key: u.key },
      { $set: { ...dataSet, updatedAt: u.updatedAt } },
      { upsert: true }
    );
    const doc = await db.collection("metrics").findOne({ source: u.source, key: u.key });
    await db.collection("snapshots").updateOne(
      { source: u.source, key: u.key, date: today },
      { $set: { source: u.source, key: u.key, date: today, data: doc ? doc.data : u.data, createdAt: new Date().toISOString() } },
      { upsert: true }
    );
  }
  console.log(`Done: ${ids.length} metrics upserted, ${ids.length} snapshots for ${today}.`);
} finally {
  await client.close();
}
