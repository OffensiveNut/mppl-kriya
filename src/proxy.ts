import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE_NAME = "kriya_session";

function getSecret(): string {
  return (
    process.env.KRIYAEKSPOR_SESSION_SECRET?.trim() ||
    "kriyaekspor-dev-only-session-secret-2027"
  );
}

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function isValidSignedSessionCookie(
  token: string | undefined
): Promise<boolean> {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [sessionId, sigHex] = parts;
  if (!sessionId || !sigHex || sigHex.length !== 64) return false;
  if (!/^[0-9a-fA-F]{64}$/.test(sigHex)) return false;

  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(getSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(sessionId)
  );
  const expectedHex = toHex(sigBuf);
  return constantTimeEquals(sigHex.toLowerCase(), expectedHex);
}

export async function proxy(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const valid = await isValidSignedSessionCookie(token);

  if (!valid) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard", "/dashboard/:path*"],
};
