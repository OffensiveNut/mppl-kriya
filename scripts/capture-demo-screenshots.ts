import { spawn } from "bun";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";

const PORT = 3115;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const APP_DIR = path.resolve(import.meta.dir, "..");
const OUT_DIR = path.join(APP_DIR, "docs", "demo-screenshots");
const TEMP_DB = "/tmp/kriyaekspor-demo-capture.db";

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function settle(page: Page, extraMs = 450) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page
    .evaluate(async () => {
      if ("fonts" in document) {
        await document.fonts.ready;
      }
      const imgs = Array.from(document.querySelectorAll("img"));
      await Promise.all(
        imgs.map((img) => {
          if (img.complete && img.naturalWidth > 0) return Promise.resolve();
          return new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 2500);
            img.addEventListener(
              "load",
              () => {
                clearTimeout(timer);
                resolve();
              },
              { once: true }
            );
            img.addEventListener(
              "error",
              () => {
                clearTimeout(timer);
                resolve();
              },
              { once: true }
            );
          });
        })
      );
    })
    .catch(() => {});
  await sleep(extraMs);
}

async function snap(page: Page, filename: string, fullPage = false) {
  await settle(page);
  const target = path.join(OUT_DIR, filename);
  await page.screenshot({ path: target, fullPage });
  const stat = fs.statSync(target);
  console.log(`Captured ${filename} (${Math.round(stat.size / 1024)} KB)`);
}

async function loginAsRole(page: Page, roleLabel: string) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: roleLabel, exact: true }).click();
  await page.waitForURL("**/dashboard");
  await page.locator("main h2").first().waitFor({ state: "visible", timeout: 10000 });
  await settle(page, 300);
}

async function logout(page: Page) {
  const desktopLogout = page.locator("aside").getByRole("button", { name: "Keluar" });
  if (await desktopLogout.isVisible()) {
    await desktopLogout.click();
  } else {
    await page.getByRole("button", { name: /Buka menu lainnya/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Keluar" }).click();
  }
  await page.waitForURL("**/login");
  await settle(page, 250);
}

function cleanTempDb() {
  for (const suffix of ["", "-wal", "-shm"]) {
    const file = `${TEMP_DB}${suffix}`;
    if (fs.existsSync(file)) {
      fs.rmSync(file, { force: true });
    }
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  cleanTempDb();

  const server = spawn(["bun", "run", "start", "--", "-p", String(PORT), "-H", "127.0.0.1"], {
    cwd: APP_DIR,
    env: {
      ...process.env,
      KRIYAEKSPOR_DB_PATH: TEMP_DB,
    },
    stdout: "ignore",
    stderr: "ignore",
  });

  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
    headless: true,
    args: ["--no-sandbox", "--disable-gpu"],
  });

  try {
    let ready = false;
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch(`${BASE_URL}/`);
        if (res.ok) {
          ready = true;
          break;
        }
      } catch {
        // retry
      }
      await sleep(250);
    }
    if (!ready) {
      throw new Error(`Next.js server failed to start on ${BASE_URL}`);
    }

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    // ------------------------------------------------------------------
    // 00. Publik & Akses (Landing Light, Landing Dark, Login 8 Roles)
    // ------------------------------------------------------------------
    await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
    await snap(page, "01-landing-light.png", false);

    // Toggle dark mode on landing page
    await page.getByRole("button", { name: /Ganti ke mode gelap/i }).click();
    await snap(page, "02-landing-dark.png", false);

    // Toggle back to light mode for crisp bright docs screenshots
    await page.getByRole("button", { name: /Ganti ke mode terang/i }).click();
    await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
    await snap(page, "03-login-8-roles.png", true);

    // ------------------------------------------------------------------
    // 01. Role Pemasok (Ibu Ratna, KTH Gunungkidul)
    // ------------------------------------------------------------------
    await loginAsRole(page, "Pemasok");
    await snap(page, "04-pemasok-beranda.png", false);

    await page.locator("aside").getByRole("link", { name: "Asal Bahan" }).click();
    await page.waitForURL("**/dashboard/batch");
    await page.locator("table tbody tr").first().waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Impor CSV" }).click();
    const csvDlg = page.getByRole("dialog");
    await csvDlg.waitFor({ state: "visible" });
    await csvDlg.locator("#batch-csv-file").setInputFiles({
      name: "daftar-pasokan-kth-gunungkidul.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "wood_or_material,supplier_name,volume_m3,legality_scheme,doc_photo_name\nKayu Jati Rakyat Kering,Koperasi Tani Hutan Gunungkidul,4.2,SVLK,nota-kth-01.jpg\nRotan Manau Pilihan,UD Rotan Nusantara,2.8,Non-Kayu/Rotan,nota-rotan-02.jpg\n",
        "utf8"
      ),
    });
    await csvDlg.getByText(/2 baris terdeteksi/).waitFor({ state: "visible" });
    await snap(page, "05-pemasok-batch-csv.png", false);
    await page.keyboard.press("Escape");
    await logout(page);

    // ------------------------------------------------------------------
    // 02. Role Verifikator LVLK (Dr. Budi Santoso) + Public QR Verify
    // ------------------------------------------------------------------
    await loginAsRole(page, "Verifikator (LVLK)");
    await page.locator("aside").getByRole("link", { name: "Verifikasi Bahan" }).click();
    await page.waitForURL("**/dashboard/batch");
    await page.locator("table tbody tr").first().waitFor({ state: "visible" });

    const yogyaBatchRow = page.locator("table tbody tr", { hasText: "BTH-YOG-2027-003" });
    await yogyaBatchRow.locator("button[role='combobox']").click();
    await page.getByRole("option", { name: "Terverifikasi" }).click();
    await yogyaBatchRow.getByText("LVLK Independen Indonesia").waitFor({ state: "visible" });
    await snap(page, "06-verifikator-batch.png", false);

    // Grab signed public verification link
    await yogyaBatchRow.getByRole("button", { name: "Lihat QR" }).click();
    const qrDialog = page.getByRole("dialog");
    await qrDialog.waitFor({ state: "visible" });
    const verifyHref = await qrDialog
      .getByRole("link", { name: "Buka Halaman Verifikasi Publik" })
      .getAttribute("href");
    await page.keyboard.press("Escape");
    await logout(page);

    // Visit public /verify/[code]?sig=... completely unauthenticated
    if (!verifyHref) {
      throw new Error("Missing public verify href from QR modal");
    }
    await page.goto(`${BASE_URL}${verifyHref}`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "BTH-YOG-2027-003" }).waitFor({ state: "visible" });
    await snap(page, "07-public-verify-qr.png", true);

    // ------------------------------------------------------------------
    // 03. Role Desainer Produk (Mbak Ayu Lestari)
    // ------------------------------------------------------------------
    await loginAsRole(page, "Desainer");
    await page.goto(`${BASE_URL}/dashboard/katalog`, { waitUntil: "networkidle" });
    await page.getByText("DSN-JPR-001").first().waitFor({ state: "visible" });
    await snap(page, "08-desainer-katalog.png", false);

    const chairCard = page
      .locator("div.rounded-2xl, div.rounded-xl", { hasText: "DSN-JPR-001" })
      .first();
    await chairCard.getByRole("button", { name: "Lihat Gambar & Pesan" }).click();
    const designerDetail = page.getByRole("dialog");
    await designerDetail.waitFor({ state: "visible" });
    await designerDetail.locator("canvas").waitFor({ state: "visible" });
    await snap(page, "09-desainer-preview-3d.png", false);

    await designerDetail.getByRole("button", { name: "Gambar Kerja 2D" }).click();
    await designerDetail.locator("img").first().waitFor({ state: "visible" });
    await snap(page, "10-desainer-preview-2d.png", false);
    await page.keyboard.press("Escape");
    await designerDetail.waitFor({ state: "hidden" });

    // Open full 2D/3D edit modal on DSN-JPR-002
    const tableCard = page
      .locator("div.rounded-2xl, div.rounded-xl", { hasText: "DSN-JPR-002" })
      .first();
    await tableCard.getByRole("button", { name: "Ubah DSN-JPR-002" }).click();
    await page.getByRole("dialog").waitFor({ state: "visible" });
    await snap(page, "11-desainer-edit-2d-3d.png", false);
    await page.keyboard.press("Escape");
    await logout(page);

    // ------------------------------------------------------------------
    // 04. Role Perajin Bengkel (Pak Suryo, Bengkel Jati Rahayu Jepara)
    // ------------------------------------------------------------------
    await loginAsRole(page, "Perajin");
    await snap(page, "12-perajin-beranda-kiss.png", false);

    await page.locator("aside").getByRole("link", { name: "Jadwal Kayu" }).click();
    await page.waitForURL("**/dashboard/kapasitas");
    await page.locator("table tbody tr").first().waitFor({ state: "visible" });
    await snap(page, "13-perajin-kapasitas.png", false);

    await page.locator("aside").getByRole("link", { name: "Asal Bahan" }).click();
    await page.waitForURL("**/dashboard/batch");
    await page.locator("table tbody tr").first().waitFor({ state: "visible" });
    await page.locator("table tbody tr").first().getByRole("button", { name: "Lihat QR" }).click();
    await page.getByRole("dialog").waitFor({ state: "visible" });
    await snap(page, "14-perajin-batch-qr.png", false);
    await page.keyboard.press("Escape");

    await page.locator("aside").getByRole("link", { name: "Pesanan" }).click();
    await page.waitForURL("**/dashboard/pesanan");
    await page.locator("table tbody tr").first().waitFor({ state: "visible" });
    await page
      .locator("table tbody tr", { hasText: "PO-2027-001" })
      .getByRole("button", { name: "Kelola" })
      .click();
    const orderDialog = page.getByRole("dialog");
    await orderDialog.waitFor({ state: "visible" });
    await orderDialog.getByRole("tab", { name: /Cek Mutu/ }).click();
    await snap(page, "15-perajin-pesanan-qc.png", false);
    await page.keyboard.press("Escape");

    await page.locator("aside").getByRole("link", { name: "Modal & Untung" }).click();
    await page.waitForURL("**/dashboard/margin");
    await page.getByLabel("Nama Barang").waitFor({ state: "visible" });
    await snap(page, "16-perajin-hpp-privat.png", true);

    // Offline sync queue demo (Perajin accesses Sinkronisasi via header status pill to keep sidebar KISS)
    await page.locator("header").getByRole("link", { name: /Status koneksi/i }).click();
    await page.waitForURL("**/dashboard/sinkronisasi");
    const offlineToggle = page.getByRole("button", { name: /Aktifkan Mode Tanpa Sinyal/i });
    if (await offlineToggle.isVisible()) {
      await offlineToggle.click();
      await settle(page, 250);
    }
    // Enqueue one offline kiln record via kapasitas so the queue is visibly non-empty
    await page.locator("aside").getByRole("link", { name: "Jadwal Kayu" }).click();
    await page.waitForURL("**/dashboard/kapasitas");
    await page.getByRole("button", { name: "Catat Jadwal" }).click();
    const capDlg = page.getByRole("dialog");
    await capDlg.getByLabel("1. Jenis Kayu").fill("Kayu Jati Perhutani (Offline)");
    await capDlg.getByLabel("2. Kapasitas per Minggu (unit)").fill("25");
    await capDlg.getByLabel("3. Lama Pengeringan (14-21 hari)").fill("16");
    await capDlg.getByRole("button", { name: "Simpan Jadwal" }).click();
    await capDlg.waitFor({ state: "hidden" });

    await page.locator("header").getByRole("link", { name: /Status koneksi/i }).click();
    await page.waitForURL("**/dashboard/sinkronisasi");
    await snap(page, "17-perajin-offline-sync.png", false);

    // Restore online mode cleanly & create a real stale LWW conflict for Koperasi screenshot later
    const onlineToggle = page.getByRole("button", { name: /Kembali Terhubung/i });
    if (await onlineToggle.isVisible()) {
      await onlineToggle.click();
      await settle(page, 400);
    }

    await page.request.post(`${BASE_URL}/api/sync`, {
      data: {
        items: [
          {
            client_uuid: "demo-conflict-ord-01",
            entity_type: "order",
            entity_id: "ord_01",
            action: "update",
            client_updated_at: "2020-01-01T00:00:00.000Z",
            payload: { status: "Siap Kirim" },
          },
        ],
      },
    });

    await page.goto(`${BASE_URL}/dashboard/pengaturan`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Akun Saya", level: 2 }).waitFor({ state: "visible" });
    await snap(page, "18-perajin-pengaturan.png", false);
    await logout(page);

    // ------------------------------------------------------------------
    // 05. Role Pembeli / Eksportir (PT Samudra Kriya Eksportindo)
    // ------------------------------------------------------------------
    await loginAsRole(page, "Pembeli / Eksportir");
    await page.locator("aside").getByRole("link", { name: "Katalog Desain" }).click();
    await page.waitForURL("**/dashboard/katalog");
    await page.getByText("DSN-JPR-002").first().waitFor({ state: "visible" });

    // Open locked design DSN-JPR-002 -> NDA Gate
    const expTableCard = page
      .locator("div.rounded-2xl, div.rounded-xl", { hasText: "DSN-JPR-002" })
      .first();
    await expTableCard.getByRole("button", { name: "Buka dengan NDA" }).click();
    const expDialog = page.getByRole("dialog");
    await expDialog.waitFor({ state: "visible" });
    await snap(page, "19-eksportir-nda-gate.png", false);

    // Sign NDA -> Watermarked 3D preview + Locked CAD + RFQ form
    await expDialog.locator('input[type="checkbox"]').check();
    await expDialog.getByRole("button", { name: "Setujui NDA & Buka Gambar" }).click();
    await expDialog.locator("canvas").waitFor({ state: "visible" });
    await expDialog.getByLabel("Watermark identitas").waitFor({ state: "visible" });
    await snap(page, "20-eksportir-watermark-rfq.png", false);
    await page.keyboard.press("Escape");
    await expDialog.waitFor({ state: "hidden" });

    // Open DSN-JPR-001 where PO is already confirmed -> CAD Unlocked!
    const expChairCard = page
      .locator("div.rounded-2xl, div.rounded-xl", { hasText: "DSN-JPR-001" })
      .first();
    await expChairCard.getByRole("button", { name: "Lihat Gambar & Pesan" }).click();
    const unlockedDialog = page.getByRole("dialog");
    await unlockedDialog.waitFor({ state: "visible" });
    await unlockedDialog.getByRole("link", { name: /Unduh File CAD/ }).waitFor({ state: "visible" });
    await unlockedDialog.getByRole("link", { name: /Unduh File CAD/ }).scrollIntoViewIfNeeded();
    await snap(page, "21-eksportir-cad-unlocked.png", false);
    await page.keyboard.press("Escape");

    // Spec Revision tab inside Pesanan as Pembeli / Eksportir
    await page.locator("aside").getByRole("link", { name: "Pesanan" }).click();
    await page.waitForURL("**/dashboard/pesanan");
    await page.locator("table tbody tr").first().waitFor({ state: "visible" });
    await page.locator("table tbody tr").first().getByRole("button", { name: "Kelola" }).click();
    const buyerDialog = page.getByRole("dialog");
    await buyerDialog.waitFor({ state: "visible" });
    await buyerDialog.getByRole("tab", { name: /Revisi Spek/ }).click();
    await snap(page, "22-pembeli-pesanan-revisi.png", false);
    await page.keyboard.press("Escape");
    await logout(page);

    // ------------------------------------------------------------------
    // 06. Role Pengurus Koperasi (Hendra Wijaya)
    // ------------------------------------------------------------------
    await loginAsRole(page, "Koperasi");
    await snap(page, "23-koperasi-beranda-mov.png", true);

    await page.locator("aside").getByRole("link", { name: "Pengiriman" }).click();
    await page.waitForURL("**/dashboard/pengiriman");
    await page.getByText("CONT-JPR-2027-01").waitFor({ state: "visible" });
    await snap(page, "24-koperasi-pengiriman.png", false);

    await page.locator("aside").getByRole("link", { name: "Data Tanpa Sinyal" }).click();
    await page.waitForURL("**/dashboard/sinkronisasi");
    await page.getByText(/Data Server Saat Ini/i).first().waitFor({ state: "visible" });
    await snap(page, "25-koperasi-sync-conflict.png", false);

    await page.locator("aside").getByRole("link", { name: "Ringkasan Margin" }).click();
    await page.waitForURL("**/dashboard/margin");
    await page.getByText(/Rantai Audit SHA-256 Utuh/).waitFor({ state: "visible" });
    await snap(page, "26-koperasi-margin-audit.png", true);
    await logout(page);

    await context.close();

    // ------------------------------------------------------------------
    // 07. Mobile PWA Viewport (390x844) — Perajin Beranda
    // ------------------------------------------------------------------
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
    });
    const mobilePage = await mobileContext.newPage();
    await loginAsRole(mobilePage, "Perajin");
    await snap(mobilePage, "28-mobile-perajin-beranda.png", false);
    await mobileContext.close();

    console.log("ALL 27 STREAMLINED DEMO SCREENSHOTS CAPTURED SUCCESSFULLY.");
  } finally {
    await browser.close();
    server.kill();
    cleanTempDb();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
