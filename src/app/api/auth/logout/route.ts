import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  deleteSessionByToken,
  extractSessionToken,
  getCurrentUser,
} from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";

export async function POST(req: Request) {
  const db = getSeededDb();
  const user = await getCurrentUser(req, db);
  const token = await extractSessionToken(req);
  deleteSessionByToken(db, token);

  if (user) {
    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      actionType: "LOGOUT",
      targetTable: "sessions",
      targetId: user.id,
      outcome: "ALLOWED",
      detail: `Pengguna ${user.name} keluar dari sesi aktif.`,
    });
  }

  const res = NextResponse.json({ ok: true }, { status: 200 });
  return clearSessionCookie(res);
}
