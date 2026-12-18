import { expect, test } from "@playwright/test";
import { attachErrorGuards, loginViaUi, logoutViaUi } from "./helpers";

test.describe("03. Kiln Capacities, Material Batches, Legality & QR Modal", () => {
  test("validates drying range and creates a kiln capacity that persists across reload", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await loginViaUi(page, "Perajin");

    await page.locator("aside").getByRole("link", { name: "Jadwal Kayu" }).click();
    await page.waitForURL("**/dashboard/kapasitas");
    await expect(
      page.getByRole("heading", { name: "Jadwal Pengeringan Kayu" })
    ).toBeVisible();

    await page.getByRole("button", { name: "Catat Jadwal" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Bypass HTML5 min/max constraint to verify React validation message on invalid drying days
    await dialog.locator("form").evaluate((f) => {
      (f as HTMLFormElement).noValidate = true;
    });
    await dialog.getByLabel("1. Jenis Kayu").fill("Kayu Trembesi E2E");
    await dialog.getByLabel("2. Kapasitas per Minggu (unit)").fill("42");
    await dialog.getByLabel("3. Lama Pengeringan (14-21 hari)").fill("10");
    await dialog.getByRole("button", { name: "Simpan Jadwal" }).click();
    await expect(
      dialog.getByText("Lama pengeringan kayu antara 14 sampai 21 hari.")
    ).toBeVisible();

    // Valid 18-day kiln schedule
    await dialog.getByLabel("3. Lama Pengeringan (14-21 hari)").fill("18");
    await dialog.getByLabel("5. Catatan Tambahan (Opsional)").fill("Uji oven E2E");
    await dialog.getByRole("button", { name: "Simpan Jadwal" }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText("Kayu Trembesi E2E").first()).toBeVisible();

    // Persists after full reload
    await page.reload();
    await expect(page.getByText("Kayu Trembesi E2E").first()).toBeVisible();

    guard.assertClean();
  });

  test("creates a material batch, inspects PNG/SVG QR & JSON download, and verifies Koperasi status upgrade", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await loginViaUi(page, "Perajin");

    await page.locator("aside").getByRole("link", { name: "Asal Bahan" }).click();
    await page.waitForURL("**/dashboard/batch");
    await expect(page.locator("table tbody tr").first()).toBeVisible();

    // Pak Suryo's seeded batches are already Terverifikasi, so hardened RBAC hides edit dropdowns on verified rows for non-verifiers.
    // Create new 5-field batch (starts unverified -> editable by Perajin)
    await page.getByRole("button", { name: "Catat Bahan" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("1. Jenis Kayu atau Bahan").fill("Rotan Cirebon E2E");
    await dialog.getByLabel("2. Nama Pemasok").fill("CV Rotan Nusantara");
    await dialog.getByLabel("3. Jumlah Volume (m³)").fill("4.5");
    await dialog.locator("#batch-scheme").click();
    await page.getByRole("option", { name: "Non-Kayu / Rotan / Bambu" }).click();
    await dialog.locator("#batch-photo-name").fill("nota-rotan-e2e.jpg");
    await dialog.getByRole("button", { name: "Simpan Catatan" }).click();

    await expect(dialog).toBeHidden();
    const newRow = page.locator("table tbody tr", { hasText: "Rotan Cirebon E2E" });
    await expect(newRow).toBeVisible();

    // Ensure Select trigger on Perajin's newly created unverified row is visible and never blank
    const perajinTrigger = newRow.locator("button[role='combobox']");
    await expect(perajinTrigger).toBeVisible();
    expect((await perajinTrigger.innerText()).trim().length).toBeGreaterThan(0);

    // Open QR modal and test PNG + SVG + legal disclaimer + JSON download
    await newRow.getByRole("button", { name: "Lihat QR" }).click();
    const qrDialog = page.getByRole("dialog");
    await expect(qrDialog.getByText("Kode QR Asal Bahan")).toBeVisible();
    const qrImg = qrDialog.locator('img[alt^="Kode QR"]');
    await expect(qrImg).toBeVisible();
    const src = await qrImg.getAttribute("src");
    expect(src).toMatch(/^data:image\/png;base64,/);

    await qrDialog.getByRole("button", { name: "Gambar Vektor" }).click();
    await expect(qrDialog.locator("svg").first()).toBeVisible();
    await expect(
      qrDialog.getByText("Verifikasi legalitas tetap kewenangan lembaga resmi.")
    ).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      qrDialog.getByRole("button", { name: "Simpan Data" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/-bundle\.json$/);

    await qrDialog.getByRole("button", { name: "Tutup", exact: true }).click();
    await expect(qrDialog).toBeHidden();

    // Filter tabs work
    await page.getByRole("tab", { name: /Terverifikasi/ }).click();
    await expect(page.locator("table tbody tr").first()).toBeVisible();
    await page.getByRole("tab", { name: /Semua/ }).click();

    // Switch to Koperasi and verify status upgrade to Terverifikasi
    await logoutViaUi(page);
    await loginViaUi(page, "Koperasi");
    await page.locator("aside").getByRole("link", { name: "Asal Bahan" }).click();
    await page.waitForURL("**/dashboard/batch");

    const kopRow = page.locator("table tbody tr", { hasText: "Rotan Cirebon E2E" });
    await expect(kopRow).toBeVisible();

    // Ensure Koperasi Select triggers (including already-verified rows) are never blank
    const kopTriggers = page.locator("table button[role='combobox']");
    const kopTriggerCount = await kopTriggers.count();
    expect(kopTriggerCount).toBeGreaterThan(0);
    for (let i = 0; i < kopTriggerCount; i++) {
      const txt = (await kopTriggers.nth(i).innerText()).trim();
      expect(txt.length, `Blank Koperasi Select trigger at row ${i}`).toBeGreaterThan(0);
    }

    await kopRow.locator("button[role='combobox']").click();
    await page.getByRole("option", { name: "Terverifikasi" }).click();
    await expect(kopRow.getByText("Terverifikasi").first()).toBeVisible();

    await page.reload();
    const reloadedRow = page.locator("table tbody tr", { hasText: "Rotan Cirebon E2E" });
    await expect(reloadedRow.getByText("Terverifikasi").first()).toBeVisible();

    guard.assertClean();
  });
});
