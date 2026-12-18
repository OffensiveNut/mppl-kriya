import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { NextRequest } from "next/server";
import { closeDb } from "@/lib/db";
import { DEMO_ACCOUNTS, DEMO_PASSWORD, getSeededDb } from "@/lib/seed";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { GET as meGet } from "@/app/api/auth/me/route";
import { proxy } from "@/proxy";

describe("Auth, Session Cookie & Middleware Guard", () => {
  let tempDir: string;
  let dbPath: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "kriya-auth-test-"));
    dbPath = path.join(tempDir, "test.db");
    process.env.KRIYAEKSPOR_DB_PATH = dbPath;
    getSeededDb(dbPath);
  });

  afterEach(() => {
    closeDb(dbPath);
    delete process.env.KRIYAEKSPOR_DB_PATH;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("hashes and verifies passwords with scrypt timingSafeEqual", () => {
    const hash = hashPassword(DEMO_PASSWORD);
    expect(hash).toContain(":");
    expect(verifyPassword(DEMO_PASSWORD, hash)).toBe(true);
    expect(verifyPassword("WrongPass123", hash)).toBe(false);
    expect(verifyPassword(DEMO_PASSWORD, "malformed")).toBe(false);
  });

  it("logs in all 6 streamlined actor roles and sets signed HttpOnly cookie", async () => {
    const rolesSeen = new Set<string>();
    for (const acc of DEMO_ACCOUNTS) {
      const res = await loginPost(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: acc.email, password: DEMO_PASSWORD }),
        })
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.user.email).toBe(acc.email);
      expect(data.user.role).toBe(acc.role);
      expect(data.user.password_hash).toBeUndefined();

      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain("kriya_session=");
      expect(setCookie.toLowerCase()).toContain("httponly");

      const cookiePair = setCookie.split(";")[0];
      const meRes = await meGet(
        new Request("http://localhost/api/auth/me", {
          headers: { cookie: cookiePair },
        })
      );
      expect(meRes.status).toBe(200);
      const meData = await meRes.json();
      expect(meData.user.role).toBe(acc.role);
      rolesSeen.add(acc.role);
    }
    expect([...rolesSeen].sort()).toEqual([
      "desainer",
      "eksportir",
      "koperasi",
      "pemasok",
      "perajin",
      "verifikator",
    ]);
  });

  it("rejects invalid credentials and invalidates session on logout", async () => {
    const badRes = await loginPost(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "perajin@kriyaekspor.id",
          password: "SalahPassword!",
        }),
      })
    );
    expect(badRes.status).toBe(401);

    const loginRes = await loginPost(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "perajin@kriyaekspor.id",
          password: DEMO_PASSWORD,
        }),
      })
    );
    const cookiePair = (loginRes.headers.get("set-cookie") ?? "").split(";")[0];

    const logoutRes = await logoutPost(
      new Request("http://localhost/api/auth/logout", {
        method: "POST",
        headers: { cookie: cookiePair },
      })
    );
    expect(logoutRes.status).toBe(200);

    const afterLogoutMe = await meGet(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie: cookiePair },
      })
    );
    expect(afterLogoutMe.status).toBe(401);
  });

  it("redirects unauthenticated /dashboard requests and permits signed cookie", async () => {
    const unauthReq = new NextRequest("http://localhost:3000/dashboard/katalog");
    const unauthRes = await proxy(unauthReq);
    expect(unauthRes.status).toBe(307);
    expect(unauthRes.headers.get("location")).toContain(
      "/login?next=%2Fdashboard%2Fkatalog"
    );

    const forgedReq = new NextRequest("http://localhost:3000/dashboard", {
      headers: { cookie: "kriya_session=ses_fake.0000000000000000" },
    });
    const forgedRes = await proxy(forgedReq);
    expect(forgedRes.status).toBe(307);

    const loginRes = await loginPost(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "koperasi@kriyaekspor.id",
          password: DEMO_PASSWORD,
        }),
      })
    );
    const cookiePair = (loginRes.headers.get("set-cookie") ?? "").split(";")[0];
    const validReq = new NextRequest("http://localhost:3000/dashboard", {
      headers: { cookie: cookiePair },
    });
    const validRes = await proxy(validReq);
    expect(validRes.status).toBe(200);
    expect(validRes.headers.get("location")).toBeNull();
  });
});
