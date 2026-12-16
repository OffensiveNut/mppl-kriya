import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { closeDb } from "@/lib/db";
import { DEMO_PASSWORD, getSeededDb } from "@/lib/seed";
import { LEGAL_DISCLAIMER } from "@/lib/validators";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as movGet } from "@/app/api/dashboard/mov/route";
import { GET as capGet, POST as capPost } from "@/app/api/capacities/route";
import {
  GET as batchGet,
  POST as batchPost,
  PATCH as batchPatch,
} from "@/app/api/batches/route";
import { GET as batchQrGet } from "@/app/api/batches/[id]/qr/route";

async function loginAs(email: string): Promise<string> {
  const res = await loginPost(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: DEMO_PASSWORD }),
    })
  );
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

describe("MOV Targets, <=5-Field Capacities/Batches, Tiered Legality & QR", () => {
  let tempDir: string;
  let dbPath: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "kriya-mov-test-"));
    dbPath = path.join(tempDir, "test.db");
    process.env.KRIYAEKSPOR_DB_PATH = dbPath;
    getSeededDb(dbPath);
  });

  afterEach(() => {
    closeDb(dbPath);
    delete process.env.KRIYAEKSPOR_DB_PATH;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("returns MOV-1..6 matching ledger baseline -> M6 -> M12 without raw HPP", async () => {
    const cookie = await loginAs("koperasi@kriyaekspor.id");
    const res = await movGet(
      new Request("http://localhost/api/dashboard/mov", {
        headers: { cookie },
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.raw_hpp_exposed).toBe(false);
    expect(data.movs).toHaveLength(6);

    const targets = Object.fromEntries(
      data.movs.map((m: { code: string; baseline_t0: number; target_m6: number; target_m12: number }) => [
        m.code,
        [m.baseline_t0, m.target_m6, m.target_m12],
      ])
    );
    expect(targets).toEqual({
      "MOV-1": [68, 80, 88],
      "MOV-2": [45, 36, 32],
      "MOV-3": [65, 85, 92],
      "MOV-4": [30, 55, 75],
      "MOV-5": [15, 24, 30],
      "MOV-6": [12, 14, 16],
    });
  });

  it("enforces <=5 quick-input fields and 14-21 day drying range on capacities", async () => {
    const cookie = await loginAs("perajin@kriyaekspor.id");

    // Reject 6th field
    const extraRes = await capPost(
      new Request("http://localhost/api/capacities", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          wood_type: "Kayu Jati",
          weekly_capacity_units: 20,
          drying_days: 16,
          drying_start_date: "2027-02-20",
          notes: "Batch baru",
          extra_field_should_fail: "invalid",
        }),
      })
    );
    expect(extraRes.status).toBe(400);

    // Reject drying_days outside 14-21
    const shortDryRes = await capPost(
      new Request("http://localhost/api/capacities", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          wood_type: "Kayu Jati",
          weekly_capacity_units: 20,
          drying_days: 10,
          drying_start_date: "2027-02-20",
        }),
      })
    );
    expect(shortDryRes.status).toBe(400);

    // Valid <=5-field input
    const okRes = await capPost(
      new Request("http://localhost/api/capacities", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          wood_type: "Kayu Jati Oven",
          weekly_capacity_units: 25,
          drying_days: 18,
          drying_start_date: "2027-02-20",
          notes: "Siap kiln",
        }),
      })
    );
    expect(okRes.status).toBe(201);
    const created = await okRes.json();
    expect(created.capacity.drying_end_date).toBe("2027-03-10");

    const listRes = await capGet(
      new Request("http://localhost/api/capacities", { headers: { cookie } })
    );
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    expect(listData.max_quick_fields).toBe(5);
    expect(listData.capacities.length).toBeGreaterThanOrEqual(5);
  });

  it("enforces <=5 fields, tiered legality, status update & QR generation on batches", async () => {
    const pemasokCookie = await loginAs("pemasok@kriyaekspor.id");
    const koperasiCookie = await loginAs("koperasi@kriyaekspor.id");

    // Reject >5 fields
    const badBatch = await batchPost(
      new Request("http://localhost/api/batches", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: pemasokCookie },
        body: JSON.stringify({
          wood_or_material: "Rotan Manau",
          supplier_name: "KTH Gunungkidul",
          volume_m3: 4.5,
          legality_scheme: "Non-Kayu/Rotan",
          doc_photo_name: "nota-rotan.jpg",
          sixth_field: "blocked",
        }),
      })
    );
    expect(badBatch.status).toBe(400);

    // Valid 5-field batch creation
    const createRes = await batchPost(
      new Request("http://localhost/api/batches", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: pemasokCookie },
        body: JSON.stringify({
          wood_or_material: "Rotan Manau",
          supplier_name: "KTH Gunungkidul",
          volume_m3: 4.5,
          legality_scheme: "Non-Kayu/Rotan",
          doc_photo_name: "nota-rotan.jpg",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.legal_disclaimer).toBe(LEGAL_DISCLAIMER);
    expect(created.batch.legality_status).toBe("Dalam Pendampingan");
    const batchId = created.batch.id;

    // Non-koperasi cannot mark Terverifikasi
    const deniedPatch = await batchPatch(
      new Request("http://localhost/api/batches", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: pemasokCookie },
        body: JSON.stringify({
          id: batchId,
          legality_status: "Terverifikasi",
        }),
      })
    );
    expect(deniedPatch.status).toBe(403);

    // Koperasi can mark Terverifikasi after institutional validation
    const okPatch = await batchPatch(
      new Request("http://localhost/api/batches", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: koperasiCookie },
        body: JSON.stringify({
          id: batchId,
          legality_status: "Terverifikasi",
          stk04_qr_token: "STK04-ROTAN-999",
        }),
      })
    );
    expect(okPatch.status).toBe(200);
    const patched = await okPatch.json();
    expect(patched.batch.legality_status).toBe("Terverifikasi");
    expect(patched.batch.stk04_qr_token).toBe("STK04-ROTAN-999");

    // Generate QR PNG + SVG + disclaimer
    const qrRes = await batchQrGet(
      new Request(`http://localhost/api/batches/${batchId}/qr`, {
        headers: { cookie: koperasiCookie },
      }),
      { params: Promise.resolve({ id: batchId }) }
    );
    expect(qrRes.status).toBe(200);
    const qrData = await qrRes.json();
    expect(qrData.legal_disclaimer).toBe(LEGAL_DISCLAIMER);
    expect(qrData.qr_png_data_url).toMatch(/^data:image\/png;base64,/);
    expect(qrData.qr_svg).toContain("<svg");

    const listRes = await batchGet(
      new Request("http://localhost/api/batches", {
        headers: { cookie: koperasiCookie },
      })
    );
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    expect(listData.legal_disclaimer).toBe(LEGAL_DISCLAIMER);
  });
});
