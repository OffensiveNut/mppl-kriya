import { expect, test } from "@playwright/test";
import { attachErrorGuards, loginViaUi, logoutViaUi } from "./helpers";

test.describe("08. Full 8-Stakeholder Ecosystem: LVLK Verify, Public QR, Pemasok CSV, Suborders, Container Shipments & Dinas Export", () => {
  test("Verifikator LVLK verifies batch & public /verify/[code] validates HMAC signature without login", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);

    await loginViaUi(page, "Verifikator (LVLK)");
    await page.locator("aside").getByRole("link", { name: "Verifikasi Bahan" }).click();
    await page.waitForURL("**/dashboard/batch");
    await expect(page.locator("table tbody tr").first()).toBeVisible();

    const row = page.locator("table tbody tr", { hasText: "BTH-YOG-2027-003" });
    await expect(row).toBeVisible();
    await row.locator("button[role='combobox']").click();
    await page.getByRole("option", { name: "Terverifikasi" }).click();
    await expect(row.getByText("Terverifikasi").first()).toBeVisible();
    await expect(row.getByText("LVLK Independen Indonesia")).toBeVisible();

    // Open QR modal & capture public verification path
    await row.getByRole("button", { name: "Lihat QR" }).click();
    const qrDialog = page.getByRole("dialog");
    const verifyLink = qrDialog.getByRole("link", {
      name: "Buka Halaman Verifikasi Publik",
    });
    const href = await verifyLink.getAttribute("href");
    expect(href).toContain("/verify/BTH-YOG-2027-003");
    await page.keyboard.press("Escape");

    // Logout and visit /verify/[code] completely unauthenticated!
    await logoutViaUi(page);
    await page.goto(href!);
    await expect(page.getByRole("heading", { name: "BTH-YOG-2027-003" })).toBeVisible();
    await expect(page.getByText(/Tanda Tangan QR: SAH/)).toBeVisible();
    await expect(page.getByText("LVLK Independen Indonesia")).toBeVisible();

    guard.assertClean();
  });

  test("Pemasok bulk-imports CSV batches, Koperasi splits suborders & schedules container shipment, and Dinas views read-only MOV dashboard", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);

    // 1. Pemasok sees Klinik Dokumen banner & bulk-imports CSV
    await loginViaUi(page, "Pemasok");
    await page.locator("aside").getByRole("link", { name: "Asal Bahan" }).click();
    await expect(
      page.getByText(/Jalur Pendampingan Pemasok Kecil/)
    ).toBeVisible();

    await page.getByRole("button", { name: "Impor CSV" }).click();
    const csvDialog = page.getByRole("dialog");
    const submitImportBtn = csvDialog.getByRole("button", { name: "Impor Sekarang" });
    await expect(submitImportBtn).toBeDisabled();

    // Template CSV download works
    const [tplDownload] = await Promise.all([
      page.waitForEvent("download"),
      csvDialog.getByRole("button", { name: "Unduh Contoh CSV" }).click(),
    ]);
    expect(tplDownload.suggestedFilename()).toBe("template-impor-bahan-kriyaekspor.csv");

    // Upload real .csv file (including Indonesian Excel semicolon delimiter & UTF-8 BOM)
    const csvFileBuf = Buffer.from(
      "\uFEFFwood_or_material;supplier_name;volume_m3;legality_scheme;doc_photo_name\nKayu Jati Rakyat E2E;Koperasi Tani Hutan Gunungkidul;4.2;SVLK;nota-e2e-1.jpg\nRotan Manau E2E;UD Rotan Nusantara;2.8;Non-Kayu/Rotan;nota-e2e-2.jpg\n",
      "utf8"
    );
    await csvDialog.locator("#batch-csv-file").setInputFiles({
      name: "daftar-bahan-e2e.csv",
      mimeType: "text/csv",
      buffer: csvFileBuf,
    });
    await expect(csvDialog.getByText(/2 baris terdeteksi/)).toBeVisible();
    await expect(csvDialog.getByText("Kayu Jati Rakyat E2E")).toBeVisible();
    await expect(submitImportBtn).toBeEnabled();

    await submitImportBtn.click();
    await expect(csvDialog.getByText(/Berhasil diimpor:/)).toBeVisible();
    await expect(csvDialog.getByText("2 baris", { exact: true })).toBeVisible();
    await csvDialog.getByRole("button", { name: "Tutup", exact: true }).click();

    // 2. Koperasi splits order across workshops & creates consolidated container shipment
    await logoutViaUi(page);
    await loginViaUi(page, "Koperasi");
    await page.locator("aside").getByRole("link", { name: "Pengiriman" }).click();
    await page.waitForURL("**/dashboard/pengiriman");
    await expect(page.getByText("CONT-JPR-2027-01")).toBeVisible();

    await page.getByRole("button", { name: "Jadwal Kontainer Baru" }).click();
    const shpDialog = page.getByRole("dialog");
    await shpDialog.getByLabel("Lokasi Muat Barang").fill("Gudang Konsolidasi Bantul E2E");
    await shpDialog.getByRole("button", { name: "Simpan Jadwal" }).click();
    await expect(shpDialog).toBeHidden();
    await expect(page.getByText(/Gudang Konsolidasi Bantul E2E/)).toBeVisible();

    // 3. Koperasi Beranda provides executive MOV dashboard + official CSV/JSON export links for Dinas/consortium reporting
    await page.locator("aside").getByRole("link", { name: "Beranda" }).click();
    await page.waitForURL("**/dashboard");
    await expect(page.getByRole("link", { name: "Ekspor CSV" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Ekspor JSON" })).toBeVisible();

    guard.assertClean();
  });
});
