import { spawn } from "bun";
import fs from "node:fs";
import path from "node:path";

const PORT = 3110;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const APP_DIR = path.resolve(import.meta.dir, "..");
const ROUTES = ["/", "/login", "/dashboard"] as const;
const MODES = ["mobile", "desktop"] as const;

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runAudit(
  route: string,
  mode: "mobile" | "desktop",
  cookieHeader: string | null
) {
  const safe = route === "/" ? "home" : route.slice(1).replace(/\//g, "_");
  const outPath = `/tmp/lh-reg-${mode}-${safe}.json`;
  const args = [
    "x",
    "lighthouse",
    `${BASE_URL}${route}`,
    "--no-enable-error-reporting",
    "--chrome-flags=--headless --no-sandbox --disable-gpu",
    "--only-categories=performance,accessibility,best-practices,seo",
    "--output=json",
    `--output-path=${outPath}`,
    "--quiet",
  ];
  if (mode === "desktop") {
    args.push("--preset=desktop");
  }
  if (cookieHeader) {
    args.push(`--extra-headers=${JSON.stringify({ Cookie: cookieHeader })}`);
  }

  const proc = spawn(["bun", ...args], {
    cwd: APP_DIR,
    env: { ...process.env, CHROME_PATH: "/usr/bin/chromium" },
    stdout: "ignore",
    stderr: "pipe",
  });
  const code = await proc.exited;
  if (!fs.existsSync(outPath)) {
    const errText = await new Response(proc.stderr).text();
    throw new Error(`Lighthouse missing report for ${mode} ${route} (code ${code}): ${errText}`);
  }
  const report = JSON.parse(fs.readFileSync(outPath, "utf8"));
  const cats = Object.fromEntries(
    Object.entries(report.categories).map(([k, v]: [string, any]) => [
      k,
      Math.round((v.score ?? 0) * 100),
    ])
  );
  const clsVal = Number(report.audits["cumulative-layout-shift"]?.numericValue ?? 0);
  const tbtVal = Number(report.audits["total-blocking-time"]?.numericValue ?? 0);
  const fcp = report.audits["first-contentful-paint"]?.displayValue;
  const lcp = report.audits["largest-contentful-paint"]?.displayValue;
  const si = report.audits["speed-index"]?.displayValue;
  const fails = Object.values(report.audits)
    .filter(
      (a: any) =>
        a.score !== null &&
        a.score < 1 &&
        a.scoreDisplayMode !== "informative" &&
        a.scoreDisplayMode !== "notApplicable"
    )
    .map((a: any) => ({ id: a.id, score: a.score, dv: a.displayValue }));

  return { route, mode, cats, metrics: { fcp, lcp, tbt: Math.round(tbtVal), cls: clsVal, si }, fails };
}

async function main() {
  const server = spawn(["bun", "run", "start", "--", "-p", String(PORT), "-H", "127.0.0.1"], {
    cwd: APP_DIR,
    stdout: "ignore",
    stderr: "ignore",
  });

  try {
    let ready = false;
    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch(`${BASE_URL}/`);
        if (res.ok) {
          ready = true;
          break;
        }
      } catch {}
      await sleep(250);
    }
    if (!ready) throw new Error(`Server failed to start on ${BASE_URL}`);

    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "perajin@kriyaekspor.id",
        password: "KriyaEkspor2027!",
      }),
    });
    if (!loginRes.ok) {
      throw new Error(`Demo login failed with HTTP ${loginRes.status}`);
    }
    const setCookie = loginRes.headers.get("set-cookie") ?? "";
    const cookieHeader = setCookie.split(";")[0];

    let allPassed = true;
    for (const mode of MODES) {
      for (const route of ROUTES) {
        const res = await runAudit(
          route,
          mode,
          route === "/dashboard" ? cookieHeader : null
        );
        console.log(
          `${mode.toUpperCase()} ${route}:`,
          JSON.stringify(res.cats),
          JSON.stringify(res.metrics),
          res.fails.length ? `fails=${JSON.stringify(res.fails)}` : "fails=[]"
        );
        const { performance, accessibility, "best-practices": bp, seo } = res.cats;
        if (
          performance !== 100 ||
          accessibility !== 100 ||
          bp !== 100 ||
          seo !== 100 ||
          res.metrics.cls > 0.01 ||
          res.metrics.tbt > 100
        ) {
          allPassed = false;
        }
      }
    }

    if (!allPassed) {
      process.exitCode = 1;
    } else {
      console.log("ALL LIGHTHOUSE AUDITS PASSED 100/100/100/100");
    }
  } finally {
    server.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
