// MongoDB connection helper (official mongodb driver).
// Connection string comes ONLY from the MONGODB_URI environment variable.
// Never hardcode it, never commit it.
import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI;
const DB_NAME = "jack-dashboard";

let cachedClient = null;
let cachedDb = null;

export async function getDb() {
  if (!uri) return null; // No env var -> caller falls back to seed data.
  if (cachedDb) return cachedDb;
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  cachedClient = client;
  cachedDb = client.db(DB_NAME);
  return cachedDb;
}

export async function closeDb() {
  if (cachedClient) {
    await cachedClient.close();
    cachedClient = null;
    cachedDb = null;
  }
}
