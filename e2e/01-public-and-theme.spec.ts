import { expect, test } from "@playwright/test";
import { assertNoHorizontalOverflow, attachErrorGuards } from "./helpers";

test.describe("01. Public Pages, SEO Assets & Theme Persistence", () => {
  test("serves landing page and static SEO/PWA assets cleanly with HTTP 200", async ({
    page,
    request,
  }) => {
    const guard = attachErrorGuards(page);

    for (const asset of [
      "/",
      "/login",
      "/favicon.ico",
      "/icon.svg",
      "/robots.txt",
      "/manifest.webmanifest",
    ]) {
      const res = await request.get(asset);
      expect(res.status(), `Asset ${asset} returned ${res.status()}`).toBe(200);
    }

    await page.goto("/");
    await expect(page).toHaveTitle(/KriyaEkspor/);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /Catat produksi bengkel, siap ekspor tanpa ribet/i,
      })
    ).toBeVisible();

    // Landmarks & anchor navigation
    await expect(page.locator("header")).toBeVisible();
    await expect(page.locator("main#main-content")).toBeVisible();
    await expect(page.locator("footer")).toBeVisible();
    await expect(page.getByRole("link", { name: "Cara Kerja" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Keamanan" })).toBeVisible();

    // Primary CTA reaches /login
    await page.getByRole("link", { name: /Masuk ke Aplikasi/i }).click();
    await page.waitForURL("**/login");
    await expect(
      page.getByRole("heading", { level: 1, name: /Masuk ke KriyaEkspor/i })
    ).toBeVisible();

    guard.assertClean();
  });

  test("toggles dark mode, persists across reload and routes with zero FOUC, and toggles back", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);

    await page.goto("/");
    // Default light mode
    await expect
      .poll(() =>
        page.evaluate(() => getComputedStyle(document.body).backgroundColor)
      )
      .toBe("rgb(248, 250, 252)");

    // Switch to dark mode
    await page.getByRole("button", { name: "Ganti ke mode gelap" }).click();
    await expect
      .poll(() =>
        page.evaluate(() => ({
          dark: document.documentElement.classList.contains("dark"),
          stored: localStorage.getItem("kriyaekspor-theme"),
          bg: getComputedStyle(document.body).backgroundColor,
        }))
      )
      .toEqual({
        dark: true,
        stored: "dark",
        bg: "rgb(11, 17, 32)",
      });

    // Reload and confirm persistence
    await page.reload();
    const afterReload = await page.evaluate(() => ({
      dark: document.documentElement.classList.contains("dark"),
      bg: getComputedStyle(document.body).backgroundColor,
    }));
    expect(afterReload).toEqual({ dark: true, bg: "rgb(11, 17, 32)" });

    // Navigate to /login and verify dark mode persists
    await page.goto("/login");
    const loginDark = await page.evaluate(() => ({
      dark: document.documentElement.classList.contains("dark"),
      bg: getComputedStyle(document.body).backgroundColor,
    }));
    expect(loginDark).toEqual({ dark: true, bg: "rgb(11, 17, 32)" });

    // Toggle back to light mode
    await page.getByRole("button", { name: "Ganti ke mode terang" }).click();
    await expect
      .poll(() =>
        page.evaluate(() => ({
          dark: document.documentElement.classList.contains("dark"),
          stored: localStorage.getItem("kriyaekspor-theme"),
          bg: getComputedStyle(document.body).backgroundColor,
        }))
      )
      .toEqual({
        dark: false,
        stored: "light",
        bg: "rgb(248, 250, 252)",
      });

    guard.assertClean();
  });

  test("has zero horizontal overflow on desktop and mobile for / and /login", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);

    for (const vp of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      for (const route of ["/", "/login"]) {
        await page.goto(route);
        await assertNoHorizontalOverflow(page);
      }
    }

    guard.assertClean();
  });
});
