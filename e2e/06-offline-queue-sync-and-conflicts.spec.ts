import { expect, test } from "@playwright/test";
import { attachErrorGuards, loginViaUi, logoutViaUi } from "./helpers";

test.describe("06. Offline Queue, Optimistic UI, Sync Flush, Side-by-Side Conflict Diff & Profile Edit", () => {
  test("queues capacity offline with optimistic row, flushes on reconnect, edits profile, and Koperasi resolves conflict with side-by-side diff", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await loginViaUi(page, "Perajin");

    // Enable simulated offline mode
    await page.goto("/dashboard/sinkronisasi");
    await expect(
      page.getByRole("heading", { name: "Data Tanpa Sinyal", level: 2 })
    ).toBeVisible();
    await page.locator("#sync-sim-offline").click();
    await expect(page.locator("header").getByText("Offline")).toBeVisible();

    // Create kiln capacity while offline -> immediately appears as optimistic row!
    await page.locator("aside").getByRole("link", { name: "Jadwal Kayu" }).click();
    await page.waitForURL("**/dashboard/kapasitas");
    await page.getByRole("button", { name: "Catat Jadwal" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Sedang Tanpa Sinyal")).toBeVisible();
    await dialog.getByLabel("1. Jenis Kayu").fill("Kayu Jati Offline E2E");
    await dialog.getByLabel("2. Kapasitas per Minggu (unit)").fill("25");
    await dialog.getByLabel("3. Lama Pengeringan (14-21 hari)").fill("15");
    await dialog.getByRole("button", { name: "Simpan Jadwal" }).click();
    await expect(dialog).toBeHidden();

    // Optimistic UI: offline item immediately visible on /dashboard/kapasitas!
    await expect(page.getByText("Kayu Jati Offline E2E").first()).toBeVisible();
    await expect(page.getByText("Belum Terkirim (Offline)").first()).toBeVisible();
    await expect(
      page.locator("header").getByText("Offline · 1 menunggu")
    ).toBeVisible();

    // Reload and confirm IndexedDB persistence
    await page.goto("/dashboard/sinkronisasi");
    await page.reload();
    await expect(page.getByText("Menunggu Dikirim (1)")).toBeVisible();
    await expect(page.getByText(/Kayu Jati Offline E2E/)).toBeVisible();

    // Turn offline simulation OFF -> reconnect auto-flushes queued IndexedDB mutations
    await page.locator("#sync-sim-offline").click();
    await expect(page.locator("header").getByText("Terhubung")).toBeVisible();
    await expect(
      page.getByText("Semua catatan di perangkat sudah terkirim.")
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Kirim Data Sekarang (0)" })
    ).toBeDisabled();

    // Verify synced item persisted on server /dashboard/kapasitas
    await page.locator("aside").getByRole("link", { name: "Jadwal Kayu" }).click();
    await page.waitForURL("**/dashboard/kapasitas");
    await expect(page.getByText("Kayu Jati Offline E2E").first()).toBeVisible();

    // Test real editable Account & Workshop Profile on /dashboard/pengaturan
    await page.locator("aside").getByRole("link", { name: "Akun" }).click();
    await page.waitForURL("**/dashboard/pengaturan");
    await expect(page.getByText("perajin@kriyaekspor.id")).toBeVisible();
    await page.getByLabel("Nomor HP / WhatsApp").fill("+62-812-2701-9999");
    await page.getByRole("button", { name: "Simpan Profil" }).click();
    await expect(page.getByText("Profil tersimpan")).toBeVisible();

    await page.locator("#settings-dark-mode").click();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.classList.contains("dark"))
      )
      .toBe(true);
    await page.locator("#settings-dark-mode").click();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.classList.contains("dark"))
      )
      .toBe(false);

    await page.getByRole("button", { name: "Perbarui Data Akun" }).click();
    await expect(page.getByText("Akun aktif")).toBeVisible();

    // Switch to Koperasi -> inspect side-by-side conflict diff -> resolve seeded conflict
    await logoutViaUi(page);
    await loginViaUi(page, "Koperasi");
    await page.locator("aside").getByRole("link", { name: "Data Tanpa Sinyal" }).click();
    await page.waitForURL("**/dashboard/sinkronisasi");

    await expect(page.getByText(/Catatan dari HP Perajin/)).toBeVisible();
    await expect(page.getByText(/Data Server Saat Ini/)).toBeVisible();
    await expect(page.getByText(/PO-2027-001/).first()).toBeVisible();

    const resolveBtn = page
      .getByRole("button", { name: "Pertahankan Data Server" })
      .first();
    await expect(resolveBtn).toBeVisible();
    await resolveBtn.click();
    await expect(page.getByText("Konflik diselesaikan")).toBeVisible();

    guard.assertClean();
  });
});
