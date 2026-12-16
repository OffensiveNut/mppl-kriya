import { NextResponse } from "next/server";
import {
  attachSessionCookie,
  createSession,
  toPublicUser,
  verifyPassword,
} from "@/lib/auth";
import type { UserRow } from "@/lib/db";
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

  const db = getSeededDb();
  const userRow = db
    .prepare("SELECT * FROM users WHERE lower(email) = lower(?) AND is_active = 1")
    .get(parsed.data.email) as UserRow | undefined;

  if (!userRow || !verifyPassword(parsed.data.password, userRow.password_hash)) {
    return NextResponse.json(
      { error: "Email atau kata sandi salah." },
      { status: 401 }
    );
  }

  const { token, expiresAt } = createSession(db, userRow.id);
  const res = NextResponse.json(
    {
      user: toPublicUser(userRow),
      expires_at: expiresAt,
    },
    { status: 200 }
  );
  return attachSessionCookie(res, token, expiresAt);
}
