// Loads data/seed.json into MongoDB (metrics collection + today's snapshots).
// Usage:
//   node scripts/seed.mjs            (needs MONGODB_URI in env or .env.local)
//   node scripts/seed.mjs --dry-run  (prints what would be written, no DB needed)
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { MongoClient } from "mongodb";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const DRY = process.argv.includes("--dry-run");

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

const seed = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "seed.json"), "utf8"));
const today = new Date().toISOString().slice(0, 10);

console.log(`Seed file: ${seed.metrics.length} metric documents (v${seed.version}, seededAt ${seed.seededAt})`);

if (DRY) {
  for (const m of seed.metrics) {
    console.log(`  would upsert metrics {source:${m.source}, key:${m.key}} + snapshot ${today}`);
  }
  console.log("Dry run — nothing written.");
  process.exit(0);
}

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not set. Copy .env.example to .env.local and fill it in, or export MONGODB_URI.");
  process.exit(1);
}

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const db = client.db("jack-dashboard");
  let upserted = 0;
  for (const m of seed.metrics) {
    await db.collection("metrics").updateOne(
      { source: m.source, key: m.key },
      { $set: { ...m, updatedAt: m.updatedAt || new Date().toISOString() } },
      { upsert: true }
    );
    await db.collection("snapshots").updateOne(
      { source: m.source, key: m.key, date: today },
      { $set: { source: m.source, key: m.key, date: today, data: m.data, createdAt: new Date().toISOString() } },
      { upsert: true }
    );
    upserted++;
  }
  console.log(`Done: ${upserted} metrics upserted, ${upserted} snapshots for ${today}.`);
} finally {
  await client.close();
}
