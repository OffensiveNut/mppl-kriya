import crypto from "node:crypto";
import { promisify } from "node:util";
import type { DatabaseSync } from "node:sqlite";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb, type LiteracyTier, type UserRole, type UserRow } from "./db";

const scryptAsync = promisify(crypto.scrypt);

export const SESSION_COOKIE_NAME = "kriya_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  workshop_id: string | null;
  workshop_name: string | null;
  cluster_city: string;
  phone: string;
  craft_specialty: string;
  literacy_tier: LiteracyTier;
}

const DEV_FALLBACK_SECRET = "kriyaekspor-dev-only-session-secret-2027";
let warnedMissingSecret = false;

export function getSessionSecret(): string {
  const secret = process.env.KRIYAEKSPOR_SESSION_SECRET?.trim();
  if (secret) {
    return secret;
  }
  if (process.env.NODE_ENV === "production" && !warnedMissingSecret) {
    warnedMissingSecret = true;
    console.warn(
      "[kriyaekspor] Peringatan: KRIYAEKSPOR_SESSION_SECRET belum diatur; memakai kunci lokal."
    );
  }
  return DEV_FALLBACK_SECRET;
}

function isSecureCookieEnabled(): boolean {
  return process.env.KRIYAEKSPOR_SECURE_COOKIE === "true";
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) {
    return false;
  }
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex || expectedHex.length !== 128) {
    return false;
  }
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (derived.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expectedBuf);
}

const DUMMY_SALT = "00112233445566778899aabbccddeeff";
const DUMMY_HASH = crypto
  .scryptSync("dummy-constant-time-password", DUMMY_SALT, 64)
  .toString("hex");

export async function verifyPasswordAsync(
  password: string,
  storedHash: string | null
): Promise<boolean> {
  if (!storedHash) {
    await scryptAsync(password, DUMMY_SALT, 64);
    return false;
  }
  const parts = storedHash.split(":");
  if (parts.length !== 2) {
    await scryptAsync(password, DUMMY_SALT, 64);
    return false;
  }
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex || expectedHex.length !== 128) {
    await scryptAsync(password, DUMMY_SALT, 64);
    return false;
  }
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (derived.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function getDummyPasswordHashForTest(): string {
  return `${DUMMY_SALT}:${DUMMY_HASH}`;
}

export function signQrPayload(params: {
  batchCode: string;
  stk04Token: string | null;
  legalityStatus: string;
}): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(
      `qr|${params.batchCode}|${params.stk04Token ?? ""}|${params.legalityStatus}`
    )
    .digest("hex")
    .slice(0, 32);
}

export function verifyQrSignature(params: {
  batchCode: string;
  stk04Token: string | null;
  legalityStatus: string;
  signature: string | null | undefined;
}): boolean {
  if (!params.signature || params.signature.length !== 32) {
    return false;
  }
  const expected = signQrPayload({
    batchCode: params.batchCode,
    stk04Token: params.stk04Token,
    legalityStatus: params.legalityStatus,
  });
  const a = Buffer.from(params.signature, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function computeSurveyDedupHash(
  workshopOrUserId: string,
  periodMonth: string
): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(`survey|${workshopOrUserId}|${periodMonth}`)
    .digest("hex");
}

export function signSessionId(sessionId: string): string {
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(sessionId)
    .digest("hex");
  return `${sessionId}.${sig}`;
}

export function verifySessionToken(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }
  const [sessionId, sigHex] = parts;
  if (!sessionId || !sigHex || sigHex.length !== 64) {
    return null;
  }
  if (!/^[0-9a-fA-F]{64}$/.test(sigHex)) {
    return null;
  }
  const expectedHex = crypto
    .createHmac("sha256", getSessionSecret())
    .update(sessionId)
    .digest("hex");
  const sigBuf = Buffer.from(sigHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (sigBuf.length !== expectedBuf.length) {
    return null;
  }
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  return sessionId;
}

export function createSession(db: DatabaseSync, userId: string): {
  sessionId: string;
  token: string;
  expiresAt: string;
} {
  const now = new Date();
  const nowIso = now.toISOString();
  // Lazily purge expired sessions to prevent unbounded growth.
  db.prepare(`DELETE FROM sessions WHERE expires_at <= ?`).run(nowIso);

  const sessionId = `ses_${crypto.randomUUID()}`;
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
  db.prepare(
    `INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`
  ).run(sessionId, userId, expiresAt, nowIso);

  return {
    sessionId,
    token: signSessionId(sessionId),
    expiresAt,
  };
}

export function deleteSessionByToken(
  db: DatabaseSync,
  token: string | null
): void {
  if (!token) return;
  const sessionId = verifySessionToken(token);
  if (!sessionId) return;
  db.prepare(`DELETE FROM sessions WHERE id = ?`).run(sessionId);
}

function parseCookieValue(
  cookieHeader: string | null,
  name: string
): string | null {
  if (!cookieHeader) return null;
  const segments = cookieHeader.split(";");
  for (const segment of segments) {
    const idx = segment.indexOf("=");
    if (idx === -1) continue;
    const key = segment.slice(0, idx).trim();
    if (key === name) {
      const raw = segment.slice(idx + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return null;
      }
    }
  }
  return null;
}

export async function extractSessionToken(
  req?: Request
): Promise<string | null> {
  if (req) {
    const authHeader = req.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      return authHeader.slice("Bearer ".length).trim();
    }
    const fromCookieHeader = parseCookieValue(
      req.headers.get("cookie"),
      SESSION_COOKIE_NAME
    );
    if (fromCookieHeader) {
      return fromCookieHeader;
    }
    return null;
  }

  try {
    const cookieStore = await cookies();
    return cookieStore.get(SESSION_COOKIE_NAME)?.value ?? null;
  } catch {
    return null;
  }
}

export function toPublicUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    workshop_id: row.workshop_id,
    workshop_name: row.workshop_name,
    cluster_city: row.cluster_city,
    phone: row.phone,
    craft_specialty: row.craft_specialty ?? "",
    literacy_tier: row.literacy_tier ?? "menengah",
  };
}

export async function getCurrentUser(
  req?: Request,
  dbOverride?: DatabaseSync
): Promise<AuthUser | null> {
  const token = await extractSessionToken(req);
  if (!token) return null;

  const sessionId = verifySessionToken(token);
  if (!sessionId) return null;

  const db = dbOverride ?? getDb();
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ? AND u.is_active = 1`
    )
    .get(sessionId, new Date().toISOString()) as UserRow | undefined;

  if (!row) return null;
  return toPublicUser(row);
}

export async function requireAuth(
  req?: Request,
  dbOverride?: DatabaseSync
): Promise<
  { user: AuthUser; error: null } | { user: null; error: NextResponse }
> {
  const user = await getCurrentUser(req, dbOverride);
  if (!user) {
    return {
      user: null,
      error: NextResponse.json(
        { error: "Autentikasi diperlukan. Silakan masuk terlebih dahulu." },
        { status: 401 }
      ),
    };
  }
  return { user, error: null };
}

export async function requireRole(
  allowedRoles: UserRole[],
  req?: Request,
  dbOverride?: DatabaseSync
): Promise<
  { user: AuthUser; error: null } | { user: null; error: NextResponse }
> {
  const auth = await requireAuth(req, dbOverride);
  if (auth.error) {
    return auth;
  }
  if (!allowedRoles.includes(auth.user.role)) {
    return {
      user: null,
      error: NextResponse.json(
        {
          error: `Peran '${auth.user.role}' tidak memiliki izin untuk aksi ini.`,
        },
        { status: 403 }
      ),
    };
  }
  return { user: auth.user, error: null };
}

export function attachSessionCookie(
  res: NextResponse,
  token: string,
  expiresAt: string
): NextResponse {
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires: new Date(expiresAt),
    secure: isSecureCookieEnabled(),
  });
  return res;
}

export function clearSessionCookie(res: NextResponse): NextResponse {
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: isSecureCookieEnabled(),
  });
  return res;
}
