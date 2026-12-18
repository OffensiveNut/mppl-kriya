import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { closeDb } from "@/lib/db";
import { computeDashboardMovData } from "@/lib/dashboard-data";
import { DEMO_PASSWORD, getSeededDb } from "@/lib/seed";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as movGet } from "@/app/api/dashboard/mov/route";
import robots from "@/app/robots";

const APP_ROOT = path.resolve(import.meta.dir, "..");

describe("Performance, Asset & SSR Regression Tests", () => {
  let tempDir: string;
  let dbPath: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "kriya-perf-test-"));
    dbPath = path.join(tempDir, "test.db");
    process.env.KRIYAEKSPOR_DB_PATH = dbPath;
    getSeededDb(dbPath);
  });

  afterEach(() => {
    closeDb(dbPath);
    delete process.env.KRIYAEKSPOR_DB_PATH;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("computeDashboardMovData matches GET /api/dashboard/mov output with strict role scoping and zero raw HPP", async () => {
    const db = getSeededDb(dbPath);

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
    const loginJson = await loginRes.json();
    const cookiePair = (loginRes.headers.get("set-cookie") ?? "").split(";")[0];

    const directData = computeDashboardMovData(db, loginJson.user);

    const apiRes = await movGet(
      new Request("http://localhost/api/dashboard/mov", {
        headers: { cookie: cookiePair },
      })
    );
    expect(apiRes.status).toBe(200);
    const apiJson = await apiRes.json();

    expect(apiJson.actor.email).toBe("perajin@kriyaekspor.id");
    expect(directData.raw_hpp_exposed).toBe(false);
    expect(apiJson.raw_hpp_exposed).toBe(false);
    expect(directData.movs).toHaveLength(6);
    // Perajin sees ONLY own workshop capacity (45) and own orders (never Bali/Yogya competitor orders)
    expect(apiJson.summary.total_weekly_capacity_units).toBe(45);
    expect(
      apiJson.recent_activity.orders.every(
        (o: { workshop_name: string }) =>
          o.workshop_name === "Bengkel Jati Rahayu Jepara"
      )
    ).toBe(true);
    // Ensure rows returned for RSC props use Object.prototype (never null-prototype SQLite rows)
    expect(Object.getPrototypeOf(directData.recent_activity.orders[0])).toBe(
      Object.prototype
    );
    expect(Object.getPrototypeOf(directData.charts.lead_time_by_cluster[0])).toBe(
      Object.prototype
    );
    expect(apiJson.movs).toEqual(directData.movs);
    expect(apiJson.summary).toEqual(directData.summary);
    expect(apiJson.charts).toEqual(directData.charts);
    expect(apiJson.recent_activity).toEqual(directData.recent_activity);
  });

  it("serves valid favicon.ico, icon.svg, robots.txt, and updated manifest colors", () => {
    const faviconPath = path.join(APP_ROOT, "public", "favicon.ico");
    expect(fs.existsSync(faviconPath)).toBe(true);
    const ico = fs.readFileSync(faviconPath);
    expect(ico.length).toBeGreaterThan(22);
    expect(ico[0]).toBe(0x00);
    expect(ico[1]).toBe(0x00);
    expect(ico[2]).toBe(0x01);
    expect(ico[3]).toBe(0x00);

    const iconSvgPath = path.join(APP_ROOT, "src", "app", "icon.svg");
    expect(fs.existsSync(iconSvgPath)).toBe(true);
    expect(fs.readFileSync(iconSvgPath, "utf8")).toContain("#0F766E");

    const robotsConfig = robots();
    expect(robotsConfig.rules).toEqual({ userAgent: "*", allow: "/" });

    const manifestPath = path.join(APP_ROOT, "public", "manifest.webmanifest");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    expect(manifest.background_color).toBe("#F8FAFC");
    expect(manifest.theme_color).toBe("#0F766E");
  });

  it("keeps dashboard home free of eager recharts imports and passes SSR initialUser in layout", () => {
    const pageSrc = fs.readFileSync(
      path.join(APP_ROOT, "src", "app", "dashboard", "page.tsx"),
      "utf8"
    );
    const homeClientSrc = fs.readFileSync(
      path.join(APP_ROOT, "src", "components", "dashboard", "DashboardHomeClient.tsx"),
      "utf8"
    );
    const layoutSrc = fs.readFileSync(
      path.join(APP_ROOT, "src", "app", "dashboard", "layout.tsx"),
      "utf8"
    );
    const marginSrc = fs.readFileSync(
      path.join(APP_ROOT, "src", "app", "dashboard", "margin", "page.tsx"),
      "utf8"
    );

    expect(pageSrc).not.toContain('from "recharts"');
    expect(homeClientSrc).not.toContain('from "recharts"');
    expect(homeClientSrc).toContain("ClusterLeadTimeChart");
    expect(marginSrc).not.toContain('from "recharts"');
    expect(marginSrc).toContain("MarginTrendChart");
    expect(layoutSrc).toContain("initialUser");
  });
});
