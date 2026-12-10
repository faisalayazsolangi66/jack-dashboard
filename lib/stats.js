// Loads dashboard data: MongoDB first, seed file as fallback.
// The page NEVER fails to render because the DB is down — it shows the
// last seeded data with stale=true so the UI can say so.
import fs from "fs";
import path from "path";
import { getDb } from "./mongo.js";

const SEED_PATH = path.join(process.cwd(), "data", "seed.json");

export function loadSeed() {
  const raw = fs.readFileSync(SEED_PATH, "utf8");
  return JSON.parse(raw);
}

export async function loadStats() {
  const seed = loadSeed();
  try {
    const db = await getDb();
    if (!db) return { metrics: seed.metrics, stale: true, source: "seed (no MONGODB_URI)" };
    const docs = await db.collection("metrics").find({}).toArray();
    if (!docs.length) return { metrics: seed.metrics, stale: true, source: "seed (DB empty)" };
    const metrics = docs.map((d) => ({
      source: d.source,
      key: d.key,
      label: d.label,
      data: d.data,
      updatedAt: d.updatedAt,
    }));
    return { metrics, stale: false, source: "mongodb" };
  } catch (err) {
    console.error("MongoDB read failed, using seed data:", err.message);
    return { metrics: seed.metrics, stale: true, source: "seed (DB unreachable)" };
  }
}

export function bySourceKey(metrics, source, key) {
  const m = metrics.find((x) => x.source === source && x.key === key);
  return m ? m.data : null;
}

export function updatedAtOf(metrics, source, key) {
  const m = metrics.find((x) => x.source === source && x.key === key);
  return m ? m.updatedAt : null;
}
