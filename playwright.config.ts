import fs from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const E2E_PORT = 3112;
const E2E_URL = `http://127.0.0.1:${E2E_PORT}`;
const SYSTEM_CHROMIUM =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  (fs.existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  expect: {
    timeout: 8_000,
  },
  reporter: [["list"], ["html", { open: "never" }]],
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: E2E_URL,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: SYSTEM_CHROMIUM
      ? {
          executablePath: SYSTEM_CHROMIUM,
          args: ["--no-sandbox", "--disable-gpu"],
        }
      : undefined,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
  webServer: {
    command: `bun run start -- -p ${E2E_PORT} -H 127.0.0.1`,
    url: E2E_URL,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      ...process.env,
      KRIYAEKSPOR_DB_PATH: "/tmp/kriyaekspor-e2e.db",
    },
  },
});
