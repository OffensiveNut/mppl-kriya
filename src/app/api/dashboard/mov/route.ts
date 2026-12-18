import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { computeDashboardMovData } from "@/lib/dashboard-data";
import { getSeededDb } from "@/lib/seed";

export async function GET(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  const data = computeDashboardMovData(db, auth.user);

  return NextResponse.json({
    actor: auth.user,
    ...data,
  });
}
