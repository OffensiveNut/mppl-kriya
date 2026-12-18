import { expect, test } from "@playwright/test";
import { attachErrorGuards, loginViaUi, logoutViaUi } from "./helpers";

test.describe("04. Restricted Catalog, NDA + Watermark, RFQ->Confirm CAD Unlock, 409 Conflict & QC", () => {
  test("blocks Pemasok from catalog/orders with 403 and isolates Perajin from competitor designs", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page, { allowExpectedHttpStatuses: [403] });

    await loginViaUi(page, "Pemasok");
    await page.goto("/dashboard/katalog");
    await expect(page.getByText("Akses Terbatas")).toBeVisible();

    await page.goto("/dashboard/pesanan");
    await expect(page.getByText("Akses Terbatas")).toBeVisible();

    await logoutViaUi(page);
    await loginViaUi(page, "Perajin");
    await page.goto("/dashboard/katalog");
    // Pak Suryo only sees Bengkel Jati Rahayu designs, never competitor Bali/Yogya designs
    await expect(page.getByText("Bengkel Jati Rahayu").first()).toBeVisible();
    await expect(page.getByText("Bali Rattan & Teak Studio")).toHaveCount(0);

    guard.assertClean();
  });

  test("Perajin uploads design, Eksportir signs NDA & submits RFQ (CAD locked), Perajin confirms PO unlocking real .step CAD download, recovers real 409 conflict, and submits PASS & FAIL QC", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page, { allowExpectedHttpStatuses: [409] });

    // 1. Perajin uploads new restricted design
    await loginViaUi(page, "Perajin");
    await page.locator("aside").getByRole("link", { name: "Katalog Saya" }).click();
    await page.waitForURL("**/dashboard/katalog");

    await page.getByRole("button", { name: "Unggah Desain" }).click();
    const uploadDialog = page.getByRole("dialog");
    await uploadDialog.getByLabel("Nama Produk").fill("Kursi Lounge E2E");
    await uploadDialog.getByLabel("Ukuran / Dimensi").fill("90 x 80 x 75 cm");
    await uploadDialog.getByRole("button", { name: "Simpan Desain" }).click();
    await expect(uploadDialog).toBeHidden();
    await expect(page.getByText("Kursi Lounge E2E")).toBeVisible();

    // 2. Switch to Eksportir -> sign NDA -> see watermarked blueprint + CAD still LOCKED
    await logoutViaUi(page);
    await loginViaUi(page, "Pembeli / Eksportir");
    await page.locator("aside").getByRole("link", { name: "Katalog Desain" }).click();
    await page.waitForURL("**/dashboard/katalog");

    const newCard = page.locator("div.rounded-2xl, div.rounded-xl", { hasText: "Kursi Lounge E2E" }).first();
    await newCard.getByRole("button", { name: "Buka dengan NDA" }).click();
    const detailDialog = page.getByRole("dialog");
    await expect(
      detailDialog.getByText("Persetujuan Kerahasiaan (NDA) Diperlukan")
    ).toBeVisible();

    const agreeBtn = detailDialog.getByRole("button", {
      name: "Setujui NDA & Buka Gambar",
    });
    await expect(agreeBtn).toBeDisabled();
    await detailDialog.locator('input[type="checkbox"]').check();
    await expect(agreeBtn).toBeEnabled();
    await agreeBtn.click();

    // Interactive 3D canvas renders by default + tiled watermark + CAD still locked
    const canvas3d = detailDialog.locator('canvas[aria-label*="Kursi Lounge E2E"]');
    await expect(canvas3d).toBeVisible();
    const canvasBox = await canvas3d.boundingBox();
    expect(canvasBox?.width ?? 0).toBeGreaterThan(100);
    expect(canvasBox?.height ?? 0).toBeGreaterThan(100);
    await expect(detailDialog.getByLabel("Watermark identitas")).toBeVisible();

    // Switch to 2D technical blueprint and verify the SVG actually decoded cleanly (naturalWidth > 0)
    await detailDialog.getByRole("button", { name: "Gambar Kerja 2D" }).click();
    const img2d = detailDialog.locator('img[alt*="Kursi Lounge E2E"]');
    await expect(img2d).toBeVisible();
    await expect
      .poll(() =>
        img2d.evaluate((el) => {
          const img = el as HTMLImageElement;
          return img.complete && img.naturalWidth > 0;
        })
      )
      .toBe(true);

    await expect(
      detailDialog.getByText(/File gambar kerja CAD \(\.step\) terkunci/)
    ).toBeVisible();

    // 3. Submit RFQ inside detail modal -> CAD MUST STILL BE LOCKED until workshop confirms!
    await detailDialog.getByLabel("Jumlah (unit)").fill("15");
    await detailDialog.getByLabel("Total Penawaran (Rp)").fill("24000000");
    await detailDialog.getByLabel("Target Kirim").fill("2027-08-10");
    await detailDialog.getByRole("button", { name: "Ajukan Permintaan Pesanan" }).click();
    await expect(page.getByText(/Permintaan pesanan .* tercatat/)).toBeVisible();
    await expect(
      detailDialog.getByText(/File gambar kerja CAD \(\.step\) terkunci/)
    ).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(detailDialog).toBeHidden();

    // 4. Switch to Perajin -> confirm RFQ -> unlocks CAD!
    await logoutViaUi(page);
    await loginViaUi(page, "Perajin");
    await page.locator("aside").getByRole("link", { name: "Pesanan" }).click();
    await page.waitForURL("**/dashboard/pesanan");

    const perajinOrderRow = page.locator("table tbody tr", { hasText: "Kursi Lounge E2E" });
    await expect(perajinOrderRow).toBeVisible();
    await perajinOrderRow.getByRole("button", { name: "Konfirmasi PO" }).click();
    await expect(perajinOrderRow.getByText("Dikonfirmasi")).toBeVisible();

    // 5. Real HTTP 409 conflict without any fake checkbox: open order modal, bump version via API behind the scenes, then save!
    await perajinOrderRow.getByRole("button", { name: "Kelola" }).click();
    const orderDialog = page.getByRole("dialog");
    await expect(orderDialog).toBeVisible();

    const ordersApiRes = await page.request.get("/api/orders");
    const ordersApiJson = (await ordersApiRes.json()) as {
      orders: Array<{ id: string; catalog_title: string; version: number }>;
    };
    const targetOrder = ordersApiJson.orders.find(
      (o) => o.catalog_title === "Kursi Lounge E2E"
    );
    expect(targetOrder).toBeDefined();

    // Concurrent background update bumps version on server
    const bgPatch = await page.request.patch("/api/orders", {
      data: {
        id: targetOrder!.id,
        expected_version: targetOrder!.version,
        status: "Produksi",
      },
    });
    expect(bgPatch.status()).toBe(200);

    // Now modal holds stale version -> saving triggers genuine 409 Conflict!
    await orderDialog.locator("#ord-status").click();
    await page.getByRole("option", { name: "Cek Mutu" }).click();
    await orderDialog.getByRole("button", { name: "Simpan Status" }).click();
    await expect(
      orderDialog.getByRole("alert").filter({ hasText: "Perlu Muat Ulang Data" })
    ).toBeVisible();

    // Recover from 409
    await orderDialog.getByRole("button", { name: "Muat Ulang Data Terbaru" }).click();
    await expect(
      orderDialog.getByRole("alert").filter({ hasText: "Perlu Muat Ulang Data" })
    ).toHaveCount(0);

    // Submit PASS QC checklist
    await orderDialog.getByRole("tab", { name: /Cek Mutu/ }).click();
    await orderDialog.getByLabel(/Kadar Air Kayu/).fill("11.0");
    await orderDialog.getByLabel("Catatan Pemeriksaan").fill("Lulus inspeksi E2E");
    await orderDialog.getByRole("button", { name: "Simpan Hasil Cek Mutu" }).click();
    await expect(orderDialog.getByText("Riwayat Cek Mutu (1)")).toBeVisible();
    await expect(orderDialog.locator("p", { hasText: "Lulus inspeksi E2E" })).toBeVisible();

    // Submit FAIL QC checklist -> triggers rework banner!
    await orderDialog.getByLabel(/Kadar Air Kayu/).fill("18.5");
    await orderDialog.getByLabel("Catatan Pemeriksaan").fill("Kadar air terlalu tinggi E2E");
    await orderDialog.getByRole("button", { name: "Simpan Hasil Cek Mutu" }).click();
    await expect(orderDialog.getByText("Riwayat Cek Mutu (2)")).toBeVisible();
    await expect(orderDialog.locator("p", { hasText: "Kadar air terlalu tinggi E2E" })).toBeVisible();
    await expect(
      orderDialog.getByText("Perlu Perbaikan Mutu Sebelum Pengiriman")
    ).toBeVisible();

    await page.keyboard.press("Escape");

    // 6. Switch back to Eksportir and verify REAL downloadable .step CAD file is unlocked!
    await logoutViaUi(page);
    await loginViaUi(page, "Pembeli / Eksportir");
    await page.locator("aside").getByRole("link", { name: "Katalog Desain" }).click();
    const expCard = page.locator("div.rounded-2xl, div.rounded-xl", { hasText: "Kursi Lounge E2E" }).first();
    await expCard.getByRole("button", { name: "Lihat Gambar & Pesan" }).click();
    const expDialog = page.getByRole("dialog");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      expDialog.getByRole("link", { name: /Unduh File CAD/ }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.step$/);

    guard.assertClean();
  });

  test("Desainer edits an existing catalog design's 2D preview SVG and 3D .obj model end-to-end", async ({
    page,
  }) => {
    const guard = attachErrorGuards(page);

    await loginViaUi(page, "Desainer");
    await page.goto("/dashboard/katalog");
    await expect(page.getByText("DSN-JPR-002")).toBeVisible();

    // Open edit modal via quick button inside Detail Modal (tests both Detail -> Edit flow)
    const card = page
      .locator("div.rounded-2xl, div.rounded-xl", { hasText: "DSN-JPR-002" })
      .first();
    await card.getByRole("button", { name: "Lihat Gambar & Pesan" }).click();
    const detailDialog = page.getByRole("dialog");
    await expect(detailDialog).toBeVisible();
    await detailDialog.getByRole("button", { name: "Ubah Desain & File 2D/3D" }).click();

    const editDialog = page.getByRole("dialog");
    await expect(editDialog.getByText(/Ubah Desain & File 2D\/3D/)).toBeVisible();

    // Upload replacement 2D SVG & 3D .obj file
    const svgBuffer = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140" width="240" height="140"><rect width="240" height="140" fill="#F8FAFC"/><rect x="20" y="20" width="200" height="100" fill="#0F766E" fill-opacity="0.15" stroke="#0F766E"/><text x="120" y="74" text-anchor="middle" font-size="14" fill="#0F172A">Blueprint 2D Revisi E2E</text></svg>',
      "utf8"
    );
    const objBuffer = Buffer.from(
      [
        "# Custom E2E Table Mesh",
        "v -0.8 0 -0.4",
        "v 0.8 0 -0.4",
        "v 0.8 0.8 -0.4",
        "v -0.8 0.8 -0.4",
        "v -0.8 0 0.4",
        "v 0.8 0 0.4",
        "v 0.8 0.8 0.4",
        "v -0.8 0.8 0.4",
        "f 1 2 3 4",
        "f 5 6 7 8",
        "f 1 2 6 5",
        "f 4 3 7 8",
      ].join("\n"),
      "utf8"
    );

    await editDialog.locator("#edit-cat-preview-file").setInputFiles({
      name: "meja-revisi-e2e.svg",
      mimeType: "image/svg+xml",
      buffer: svgBuffer,
    });
    await expect(editDialog.getByText(/Siap diunggah: meja-revisi-e2e\.svg/)).toBeVisible();

    await editDialog.locator("#edit-cat-cad-file").setInputFiles({
      name: "meja-revisi-e2e.obj",
      mimeType: "model/obj",
      buffer: objBuffer,
    });
    await expect(editDialog.getByText(/Siap diunggah: meja-revisi-e2e\.obj/)).toBeVisible();

    await editDialog.getByRole("button", { name: "Simpan Perubahan" }).click();
    await expect(editDialog).toBeHidden();
    await expect(page.getByText(/Desain & berkas 2D\/3D diperbarui/)).toBeVisible();

    // Reopen detail modal and verify custom 3D .obj badge + decoded 2D image + downloadable .obj file
    await card.getByRole("button", { name: "Lihat Gambar & Pesan" }).click();
    const updatedDialog = page.getByRole("dialog");
    await expect(updatedDialog.getByText(/Model 3D Kustom \(\.obj\)/)).toBeVisible();

    await updatedDialog.getByRole("button", { name: "Gambar Kerja 2D" }).click();
    const updatedImg = updatedDialog.locator('img[alt*="Meja Konsol"]');
    await expect(updatedImg).toBeVisible();
    await expect
      .poll(() =>
        updatedImg.evaluate((el) => {
          const img = el as HTMLImageElement;
          return img.complete && img.naturalWidth > 0;
        })
      )
      .toBe(true);

    const [objDownload] = await Promise.all([
      page.waitForEvent("download"),
      updatedDialog.getByRole("link", { name: /Unduh File CAD/ }).click(),
    ]);
    expect(objDownload.suggestedFilename()).toBe("meja-revisi-e2e.obj");

    guard.assertClean();
  });
});
