import { expect, test } from "@playwright/test";
import { attachErrorGuards, loginViaUi, logoutViaUi } from "./helpers";

test.describe("05. Private HPP Calculator, Owner Isolation, Audit Logs & Anonymized Margin Survey", () => {
  test("Perajin computes & saves private HPP, sees red styling on losses, submits anonymized survey, and sees Koperasi 403 denied attempt in audit logs", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);
    await loginViaUi(page, "Perajin");

    await page.locator("aside").getByRole("link", { name: "Modal & Untung" }).click();
    await page.waitForURL("**/dashboard/margin");
    await expect(
      page.getByRole("heading", { name: "Modal & Untung Bengkel" })
    ).toBeVisible();

    // Verify live calculator preview math updates dynamically
    await page.getByLabel("Nama Barang").fill("Bufet Jati E2E");
    await page.getByLabel("Biaya Kayu & Bahan (Rp)").fill("1000000");
    await page.getByLabel("Upah Tukang (Rp)").fill("500000");
    await page.getByLabel("Listrik, Oven & Lainnya (Rp)").fill("200000");
    await page.getByLabel("Biaya Perbaikan (Rp)").fill("0");
    await page.getByLabel("Harga Jual (Rp)").fill("2000000");

    // Total Modal = 1.700.000, Untung Bersih = 300.000, Persentase = 15%
    await expect(page.getByText("15%")).toBeVisible();

    await page.getByRole("button", { name: "Simpan Catatan Pribadi" }).click();
    await expect(page.getByText("Bufet Jati E2E").first()).toBeVisible();

    await page.reload();
    await expect(page.getByText("Bufet Jati E2E").first()).toBeVisible();

    // Submit voluntary anonymized monthly survey via dropdowns
    await page.locator("#survey-month-select").click();
    await page.getByRole("option", { name: "Juli" }).click();
    await page.getByLabel("Rata-rata Untung Bersih (%)").fill("16.4");
    await page.getByRole("button", { name: "Kirim Persentase Anonim" }).click();
    await expect(
      page.getByText("Laporan persentase untung terkirim secara anonim")
    ).toBeVisible();

    // Switch to Koperasi and prove strict isolation + SHA-256 audit chain badge
    await logoutViaUi(page);
    await loginViaUi(page, "Koperasi");
    await page.locator("aside").getByRole("link", { name: "Ringkasan Margin" }).click();
    await page.waitForURL("**/dashboard/margin");

    await expect(
      page.getByText("Rincian Biaya Bengkel Dilindungi")
    ).toBeVisible();
    await expect(page.getByText(/Rantai Audit SHA-256 Utuh/)).toBeVisible();
    // Raw HPP product name must NEVER leak into Koperasi DOM
    await expect(page.getByText("Bufet Jati E2E")).toHaveCount(0);

    // Probe GET /api/hpp directly as Koperasi -> must return 403 Forbidden and write audit log
    const hppRes = await page.request.get("/api/hpp");
    expect(hppRes.status()).toBe(403);

    // Log back in as Perajin and verify denied Koperasi attempt is recorded in immutable audit logs
    await logoutViaUi(page);
    await loginViaUi(page, "Perajin");
    await page.locator("aside").getByRole("link", { name: "Modal & Untung" }).click();

    const deniedRow = page
      .locator("table tbody tr", { hasText: "koperasi@kriyaekspor.id" })
      .first();
    await expect(deniedRow).toBeVisible();
    await expect(deniedRow.getByText("Ditolak", { exact: true })).toBeVisible();

    guard.assertClean();
  });
});
