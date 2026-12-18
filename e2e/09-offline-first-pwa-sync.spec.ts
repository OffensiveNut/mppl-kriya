import { expect, test } from "@playwright/test";
import { loginViaUi } from "./helpers";

test.describe("09. Real Offline-First PWA (Full Browser Offline -> Multi-Page Nav & Writes -> Auto-Sync on Reconnect)", () => {
  test("works completely offline across routes, reloads offline, queues 3 entity writes, and auto-syncs when internet returns", async ({
    page,
    context,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await loginViaUi(page, "Perajin");

    // 1. Wait for Service Worker v4 to activate and control this page
    await page.evaluate(async () => {
      if ("serviceWorker" in navigator) {
        await navigator.serviceWorker.ready;
      }
    });
    // Reload once if SW just installed so navigator.serviceWorker.controller is active
    const hasController = await page.evaluate(
      () => Boolean(navigator.serviceWorker?.controller)
    );
    if (!hasController) {
      await page.reload();
      await page.waitForSelector("main h2");
    }

    // 2. Trigger explicit offline warmup on /dashboard/sinkronisasi & wait for "Siap Offline"
    await page.goto("/dashboard/sinkronisasi");
    await expect(
      page.getByRole("heading", { name: "Data Tanpa Sinyal", level: 2 })
    ).toBeVisible();
    const warmBtn = page.getByRole("button", { name: "Perbarui Cache Offline" });
    await expect(warmBtn).toBeEnabled();
    await warmBtn.click();
    await expect(page.getByText("Cache offline diperbarui")).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByText("Siap Offline")).toBeVisible();
    // Give SW WARM_ROUTES message a brief moment to settle static chunks
    await page.waitForTimeout(800);

    // 3. SEVER REAL NETWORK CONNECTION (true offline, NOT simulated switch!)
    await context.setOffline(true);

    try {
      // Full hard reload while 100% offline -> Service Worker serves cached page!
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "Data Tanpa Sinyal", level: 2 })
      ).toBeVisible();
      await expect(page.locator("header").getByText(/Offline/)).toBeVisible();

      // Navigate across cached dashboard routes while 100% offline
      await page.locator("aside").getByRole("link", { name: "Jadwal Kayu" }).click();
      await page.waitForURL("**/dashboard/kapasitas");
      await expect(page.getByText("Kayu Jati Perhutani").first()).toBeVisible();

      // Write #1 offline: Create new kiln drying capacity
      await page.getByRole("button", { name: "Catat Jadwal" }).click();
      const capDialog = page.getByRole("dialog");
      await capDialog.getByLabel("1. Jenis Kayu").fill("Jati Real Offline PWA");
      await capDialog.getByLabel("2. Kapasitas per Minggu (unit)").fill("32");
      await capDialog.getByLabel("3. Lama Pengeringan (14-21 hari)").fill("16");
      await capDialog.getByRole("button", { name: "Simpan Jadwal" }).click();
      await expect(capDialog).toBeHidden();
      await expect(page.getByText("Jati Real Offline PWA").first()).toBeVisible();
      await expect(
        page.locator("header").getByText("Offline · 1 menunggu")
      ).toBeVisible();

      // Navigate to Asal Bahan while 100% offline & verify cached batches + Write #2
      await page.locator("aside").getByRole("link", { name: "Asal Bahan" }).click();
      await page.waitForURL("**/dashboard/batch");
      await expect(page.getByText(/BTH-JPR-/).first()).toBeVisible();

      await page.getByRole("button", { name: "Catat Bahan" }).click();
      const batchDialog = page.getByRole("dialog");
      await batchDialog
        .getByLabel("1. Jenis Kayu atau Bahan")
        .fill("Rotan Real Offline PWA");
      await batchDialog.getByLabel("2. Nama Pemasok").fill("CV Rotan Offline");
      await batchDialog.getByLabel("3. Jumlah Volume (m³)").fill("4.5");
      await batchDialog.getByRole("button", { name: "Simpan Catatan" }).click();
      await expect(batchDialog).toBeHidden();
      await expect(page.getByText("Rotan Real Offline PWA").first()).toBeVisible();
      await expect(
        page.locator("header").getByText("Offline · 2 menunggu")
      ).toBeVisible();

      // Navigate to Modal & Untung (HPP) while 100% offline & verify cached HPP + Write #3
      await page.locator("aside").getByRole("link", { name: "Modal & Untung" }).click();
      await page.waitForURL("**/dashboard/margin");
      await expect(page.getByLabel("Nama Barang")).toBeVisible();
      await page.getByLabel("Nama Barang").fill("Kursi Real Offline HPP");
      await page.getByLabel("Biaya Kayu & Bahan (Rp)").fill("500000");
      await page.getByLabel("Upah Tukang (Rp)").fill("250000");
      await page.getByLabel("Listrik, Oven & Lainnya (Rp)").fill("100000");
      await page.getByLabel("Harga Jual (Rp)").fill("1350000");
      await page.getByRole("button", { name: "Simpan Catatan Pribadi" }).click();
      await expect(page.getByText("Kursi Real Offline HPP").first()).toBeVisible();
      await expect(
        page.locator("header").getByText("Offline · 3 menunggu")
      ).toBeVisible();

      // Navigate to Katalog Saya while 100% offline & open 3D PBR viewer!
      await page.locator("aside").getByRole("link", { name: "Katalog Saya" }).click();
      await page.waitForURL("**/dashboard/katalog");
      await expect(
        page.getByText("Kursi Makan Jati Ukir Kontemporer").first()
      ).toBeVisible();
      await page
        .locator("div.rounded-2xl, div.rounded-xl", {
          hasText: "Kursi Makan Jati Ukir Kontemporer",
        })
        .first()
        .getByRole("button", { name: /Lihat Gambar/ })
        .click();
      const catDialog = page.getByRole("dialog");
      await expect(
        catDialog.locator('canvas[aria-label*="Kursi Makan Jati"]')
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(catDialog).toBeHidden();
    } finally {
      // 4. RESTORE REAL NETWORK CONNECTION -> Auto-sync must fire without clicking any button!
      await context.setOffline(false);
    }

    // Wait for automatic reconnect reachability probe + automatic queue flush to drain all 3 items
    await expect(page.locator("header").getByText("Terhubung")).toBeVisible({
      timeout: 15000,
    });
    await expect(page.locator("header").getByText(/menunggu/)).toHaveCount(0, {
      timeout: 15000,
    });

    // 5. Verify all 3 offline-created records are permanently saved on the server across clean reloads!
    await page.goto("/dashboard/kapasitas");
    await page.reload();
    await expect(page.getByText("Jati Real Offline PWA").first()).toBeVisible();

    await page.goto("/dashboard/batch");
    await page.reload();
    await expect(page.getByText("Rotan Real Offline PWA").first()).toBeVisible();

    await page.goto("/dashboard/margin");
    await page.reload();
    await expect(page.getByText("Kursi Real Offline HPP").first()).toBeVisible();

    expect(
      pageErrors,
      `Uncaught page errors during offline/online flow: ${pageErrors.join(" | ")}`
    ).toEqual([]);
  });
});
