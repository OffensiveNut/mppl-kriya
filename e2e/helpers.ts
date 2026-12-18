import { expect, type Page } from "@playwright/test";

export interface ErrorGuard {
  pageErrors: string[];
  consoleErrors: string[];
  serverErrors: string[];
  assertClean: () => void;
}

export function attachErrorGuards(
  page: Page,
  options?: { allowExpectedHttpStatuses?: number[] }
): ErrorGuard {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const serverErrors: string[] = [];
  const allowedStatuses = new Set(options?.allowExpectedHttpStatuses ?? []);

  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      // Ignore browser network 401/403/409 logs when intentionally testing error states
      if (
        allowedStatuses.size > 0 &&
        [...allowedStatuses].some((code) => text.includes(String(code)))
      ) {
        return;
      }
      consoleErrors.push(text);
    }
  });

  page.on("response", (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  return {
    pageErrors,
    consoleErrors,
    serverErrors,
    assertClean() {
      expect(pageErrors, `Uncaught page errors: ${pageErrors.join(" | ")}`).toEqual([]);
      expect(
        consoleErrors,
        `Console errors: ${consoleErrors.join(" | ")}`
      ).toEqual([]);
      expect(
        serverErrors,
        `HTTP 5xx responses: ${serverErrors.join(" | ")}`
      ).toEqual([]);
    },
  };
}

export type DemoRoleButtonLabel =
  | "Perajin"
  | "Pemasok"
  | "Desainer"
  | "Pembeli / Eksportir"
  | "Koperasi"
  | "Verifikator (LVLK)";

export async function loginViaUi(page: Page, roleLabel: DemoRoleButtonLabel) {
  await page.goto("/login");
  await page.getByRole("button", { name: roleLabel, exact: true }).click();
  await page.waitForURL("**/dashboard");
  await expect(page.locator("main h2")).toBeVisible();
}

export async function logoutViaUi(page: Page) {
  const desktopLogout = page.locator("aside").getByRole("button", { name: "Keluar" });
  if (await desktopLogout.isVisible()) {
    await desktopLogout.click();
  } else {
    await page.getByRole("button", { name: /Buka menu lainnya/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Keluar" }).click();
  }
  await page.waitForURL("**/login");
}

export async function assertNoHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    scrollWidth,
    `Horizontal overflow detected at ${page.url()}: scrollWidth=${scrollWidth} > innerWidth=${innerWidth}`
  ).toBeLessThanOrEqual(innerWidth);
}
