// POST /api/ingest — authenticated write endpoint for the hourly VM updater.
// The VM never holds MONGODB_URI; this route runs on Vercel (where the env
// var lives) and does the MongoDB writes itself.
//
// Auth: Authorization: Bearer <INGEST_SECRET> (INGEST_SECRET env var).
// Missing/wrong token -> 401, no detail. If INGEST_SECRET is not configured
// at all -> 503 (ingest disabled, never open).
//
// Body: { metrics: [{source, key, data}], activity: [{text, at, kind}] }
// - metrics: upserted into the `metrics` collection (match on source+key).
//   `data` is PARTIALLY merged (data.<field>), same semantics as the
//   updater: totals the logs don't know about are never wiped.
// - activity: merged into the activity feed (metrics doc source=activity,
//   key=feed, data.events), newest first, capped at 100, deduplicated.
//   Items may also use the feed shape {date, time, source, text}.
// - A snapshot is written for each upserted metric (one per source+key/day).
// Invalid entries are skipped, never crash the route.
// MongoDB down -> 503, never a crash.
//
// Response: {ok:true, upserted:N, skipped:M}
import { NextResponse } from "next/server";
import crypto from "crypto";
import { getDb } from "@/lib/mongo";

export const dynamic = "force-dynamic";

function safeEqual(a, b) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function isValidMetric(m) {
  return (
    isPlainObject(m) &&
    typeof m.source === "string" &&
    m.source.length > 0 &&
    typeof m.key === "string" &&
    m.key.length > 0 &&
    isPlainObject(m.data)
  );
}

// Normalize an activity item into the feed shape {date, time, source, text}.
// Accepts {text, at, kind} (updater payload) and {date, time, source, text}
// (feed shape). Returns null when the item is unusable.
function normalizeActivityItem(item) {
  if (!isPlainObject(item) || typeof item.text !== "string" || !item.text.trim()) return null;
  let date = "";
  let time = "";
  let source = "";
  if (typeof item.date === "string") date = item.date.trim();
  if (typeof item.time === "string") time = item.time.trim();
  if (typeof item.source === "string") source = item.source.trim();
  if (typeof item.at === "string") {
    const m = item.at.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/);
    if (m) {
      if (!date) date = m[1];
      if (!time) time = m[2] || "";
    }
  }
  if (typeof item.kind === "string" && !source) source = item.kind.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { date, time, source: source || "Update", text: item.text.trim() };
}

export async function POST(req) {
  const secret = process.env.INGEST_SECRET;
  if (!secret) {
    return NextResponse.json({ ok: false, error: "ingest not configured" }, { status: 503 });
  }
  const auth = req.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token || !safeEqual(token, secret)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }
  if (!isPlainObject(body)) {
    return NextResponse.json({ ok: false, error: "invalid body" }, { status: 400 });
  }

  const metrics = Array.isArray(body.metrics) ? body.metrics : [];
  const activityRaw = Array.isArray(body.activity) ? body.activity : [];

  let db;
  try {
    db = await getDb();
  } catch (err) {
    console.error("Ingest: MongoDB connect failed:", err.message);
    return NextResponse.json({ ok: false, error: "database unavailable" }, { status: 503 });
  }
  if (!db) {
    return NextResponse.json({ ok: false, error: "database unavailable" }, { status: 503 });
  }

  const today = new Date().toISOString().slice(0, 10);
  const now = new Date();
  let upserted = 0;
  let skipped = 0;

  try {
    for (const m of metrics) {
      if (!isValidMetric(m)) {
        skipped++;
        continue;
      }
      // Partial merge: only the fields the caller knows are $set inside data.
      const dataSet = {};
      for (const [k, v] of Object.entries(m.data)) dataSet[`data.${k}`] = v;
      await db.collection("metrics").updateOne(
        { source: m.source, key: m.key },
        { $set: { ...dataSet, updatedAt: now } },
        { upsert: true }
      );
      const doc = await db.collection("metrics").findOne({ source: m.source, key: m.key });
      await db.collection("snapshots").updateOne(
        { source: m.source, key: m.key, date: today },
        { $set: { source: m.source, key: m.key, date: today, data: doc ? doc.data : m.data, createdAt: now } },
        { upsert: true }
      );
      upserted++;
    }

    const items = activityRaw.map(normalizeActivityItem).filter(Boolean);
    skipped += activityRaw.length - items.length;
    if (items.length) {
      const feedDoc = await db.collection("metrics").findOne({ source: "activity", key: "feed" });
      const existing =
        feedDoc && feedDoc.data && Array.isArray(feedDoc.data.events) ? feedDoc.data.events : [];
      const seen = new Set(existing.map((e) => `${e.date}|${e.source}|${e.text}`));
      const merged = [...existing];
      for (const it of items) {
        const k = `${it.date}|${it.source}|${it.text}`;
        if (!seen.has(k)) {
          seen.add(k);
          merged.push(it);
        }
      }
      merged.sort((a, b) => (a.date + (a.time || "")) < (b.date + (b.time || "")) ? 1 : -1);
      const capped = merged.slice(0, 100);
      await db.collection("metrics").updateOne(
        { source: "activity", key: "feed" },
        { $set: { "data.events": capped, updatedAt: now } },
        { upsert: true }
      );
      const feedAfter = await db.collection("metrics").findOne({ source: "activity", key: "feed" });
      await db.collection("snapshots").updateOne(
        { source: "activity", key: "feed", date: today },
        { $set: { source: "activity", key: "feed", date: today, data: feedAfter ? feedAfter.data : { events: capped }, createdAt: now } },
        { upsert: true }
      );
      upserted++;
    }
  } catch (err) {
    console.error("Ingest: MongoDB write failed:", err.message);
    return NextResponse.json({ ok: false, error: "database unavailable" }, { status: 503 });
  }

  return NextResponse.json({ ok: true, upserted, skipped });
}
