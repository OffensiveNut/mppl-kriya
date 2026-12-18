import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  attachSessionCookie,
  createSession,
  toPublicUser,
  verifyPasswordAsync,
} from "@/lib/auth";
import { recordAuditLog, type UserRow } from "@/lib/db";
import {
  checkRateLimit,
  getClientIp,
  recordFailedAttempt,
  resetRateLimit,
} from "@/lib/rate-limit";
import { getSeededDb } from "@/lib/seed";
import { loginSchema } from "@/lib/validators";

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Format JSON permintaan tidak valid." },
      { status: 400 }
    );
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Email atau kata sandi tidak memenuhi format.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const rateKey = `${getClientIp(req)}:${normalizedEmail}`;
  const rate = checkRateLimit(rateKey);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Terlalu banyak percobaan masuk gagal. Coba lagi dalam ${rate.retryAfterSeconds} detik.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds) },
      }
    );
  }

  const db = getSeededDb();
  const userRow = db
    .prepare("SELECT * FROM users WHERE lower(email) = lower(?) AND is_active = 1")
    .get(normalizedEmail) as UserRow | undefined;

  // Constant-time scrypt verification even when email is not found.
  const passwordOk = await verifyPasswordAsync(
    parsed.data.password,
    userRow?.password_hash ?? null
  );

  if (!userRow || !passwordOk) {
    recordFailedAttempt(rateKey);
    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: userRow?.id ?? null,
      actorEmail: normalizedEmail,
      actorRole: userRow?.role ?? "anonymous",
      actionType: "LOGIN_FAILED",
      targetTable: "sessions",
      targetId: normalizedEmail,
      outcome: "DENIED",
      detail: "Percobaan masuk gagal karena email atau kata sandi tidak cocok.",
    });
    return NextResponse.json(
      { error: "Email atau kata sandi salah." },
      { status: 401 }
    );
  }

  resetRateLimit(rateKey);
  const { token, expiresAt } = createSession(db, userRow.id);

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: userRow.id,
    actorEmail: userRow.email,
    actorRole: userRow.role,
    actionType: "LOGIN_SUCCESS",
    targetTable: "sessions",
    targetId: userRow.id,
    outcome: "ALLOWED",
    detail: `Pengguna ${userRow.name} (${userRow.role}) berhasil masuk ke portal.`,
  });

  const res = NextResponse.json(
    {
      user: toPublicUser(userRow),
      expires_at: expiresAt,
    },
    { status: 200 }
  );
  return attachSessionCookie(res, token, expiresAt);
}
