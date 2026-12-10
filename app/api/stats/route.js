// GET /api/stats — everything the dashboard page needs, as JSON.
// Reads MongoDB; falls back to the seed file if the DB is empty or down.
import { NextResponse } from "next/server";
import { loadStats } from "@/lib/stats";

export const dynamic = "force-dynamic";

export async function GET() {
  const { metrics, stale, source } = await loadStats();
  return NextResponse.json({ stale, source, metrics, fetchedAt: new Date().toISOString() });
}
