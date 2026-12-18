import { expect, test } from "@playwright/test";
import {
  assertNoHorizontalOverflow,
  attachErrorGuards,
  loginViaUi,
  logoutViaUi,
} from "./helpers";

test.describe("07. Mobile Viewport (390x844) Sweep & Accessibility Checks", () => {
  test("has zero horizontal overflow, working mobile bottom nav & drawer, and clean light/dark rendering across all 10 routes", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await page.setViewportSize({ width: 390, height: 844 });

    // Public routes
    await page.goto("/");
    await expect(
      page.locator('a[href="#main-content"]', { hasText: "Langsung ke isi utama" })
    ).toBeAttached();
    await assertNoHorizontalOverflow(page);

    await page.goto("/login");
    await assertNoHorizontalOverflow(page);

    // Perajin mobile sweep
    await loginViaUi(page, "Perajin");
    const bottomNav = page.locator('nav[aria-label="Navigasi seluler"]');
    await expect(bottomNav).toBeVisible();

    for (const route of [
      "/dashboard",
      "/dashboard/kapasitas",
      "/dashboard/batch",
      "/dashboard/pesanan",
      "/dashboard/margin",
      "/dashboard/sinkronisasi",
      "/dashboard/pengaturan",
    ]) {
      await page.goto(route);
      await expect(page.locator("main#main-content")).toBeVisible();
      await assertNoHorizontalOverflow(page);
    }

    // Mobile drawer opens and closes on Escape
    await page.getByRole("button", { name: /Buka menu lainnya/ }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();

    // Switch to Dark Mode on mobile and sweep Eksportir + Katalog + Pengiriman
    await page.getByRole("button", { name: "Ganti ke mode gelap" }).click();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.classList.contains("dark"))
      )
      .toBe(true);

    await logoutViaUi(page);
    await loginViaUi(page, "Pembeli / Eksportir");
    for (const route of [
      "/dashboard",
      "/dashboard/katalog",
      "/dashboard/pesanan",
      "/dashboard/pengiriman",
    ]) {
      await page.goto(route);
      await assertNoHorizontalOverflow(page);
      const isDark = await page.evaluate(() =>
        document.documentElement.classList.contains("dark")
      );
      expect(isDark).toBe(true);
    }

    // Verify all visible images are loaded cleanly
    const brokenImages = await page.evaluate(() =>
      Array.from(document.querySelectorAll("img"))
        .filter((img) => !img.complete || img.naturalWidth === 0)
        .map((img) => img.src)
    );
    expect(brokenImages).toEqual([]);

    guard.assertClean();
  });
});
