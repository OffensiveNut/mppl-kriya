import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  deleteSessionByToken,
  extractSessionToken,
} from "@/lib/auth";
import { getSeededDb } from "@/lib/seed";

export async function POST(req: Request) {
  const db = getSeededDb();
  const token = await extractSessionToken(req);
  deleteSessionByToken(db, token);

  const res = NextResponse.json({ ok: true }, { status: 200 });
  return clearSessionCookie(res);
}
