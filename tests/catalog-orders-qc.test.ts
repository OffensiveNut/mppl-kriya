import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { closeDb } from "@/lib/db";
import { DEMO_PASSWORD, getSeededDb } from "@/lib/seed";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as catalogGet, POST as catalogPost } from "@/app/api/catalog/route";
import { POST as ndaPost } from "@/app/api/catalog/[id]/nda/route";
import {
  GET as ordersGet,
  POST as ordersPost,
  PATCH as ordersPatch,
} from "@/app/api/orders/route";
import { POST as qcPost } from "@/app/api/qc/route";
import { GET as movGet } from "@/app/api/dashboard/mov/route";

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

describe("Restricted Catalog, NDA + Watermark, PO 409 Lock & QC MOV-1", () => {
  let tempDir: string;
  let dbPath: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "kriya-cat-ord-test-"));
    dbPath = path.join(tempDir, "test.db");
    process.env.KRIYAEKSPOR_DB_PATH = dbPath;
    getSeededDb(dbPath);
  });

  afterEach(() => {
    closeDb(dbPath);
    delete process.env.KRIYAEKSPOR_DB_PATH;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("isolates competitor workshop designs and blocks pemasok from catalog", async () => {
    const perajinJepara = await loginAs("perajin@kriyaekspor.id");
    const pemasok = await loginAs("pemasok@kriyaekspor.id");

    const pemasokRes = await catalogGet(
      new Request("http://localhost/api/catalog", { headers: { cookie: pemasok } })
    );
    expect(pemasokRes.status).toBe(403);

    const jeparaRes = await catalogGet(
      new Request("http://localhost/api/catalog", {
        headers: { cookie: perajinJepara },
      })
    );
    expect(jeparaRes.status).toBe(200);
    const jeparaData = await jeparaRes.json();
    expect(
      jeparaData.items.every(
        (i: { owner_workshop_id: string }) =>
          i.owner_workshop_id === "ws-jepara-01"
      )
    ).toBe(true);

    // Direct lookup of Yogyakarta workshop design cat_03 by Jepara perajin -> 403
    const crossRes = await catalogGet(
      new Request("http://localhost/api/catalog?id=cat_03", {
        headers: { cookie: perajinJepara },
      })
    );
    expect(crossRes.status).toBe(403);
  });

  it("requires NDA before watermarked preview, keeps CAD locked pre-PO, and unlocks on PO", async () => {
    const eksportir = await loginAs("eksportir@kriyaekspor.id");
    const perajin = await loginAs("perajin@kriyaekspor.id");

    // Upload a fresh design
    const uploadRes = await catalogPost(
      new Request("http://localhost/api/catalog", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({
          title: "Bangku Taman Jati Ukir",
          category: "Kursi & Bangku",
          wood_or_material: "Kayu Jati Grade A",
          dimensions: "150 x 60 x 85 cm",
          lead_days: 20,
          moisture_limit_pct: 12,
          price_band_public: "Rp2.800.000 - Rp3.200.000",
        }),
      })
    );
    expect(uploadRes.status).toBe(201);
    const { item: newItem } = await uploadRes.json();

    // Before NDA: preview locked & CAD locked
    const beforeNda = await catalogGet(
      new Request(`http://localhost/api/catalog?id=${newItem.id}`, {
        headers: { cookie: eksportir },
      })
    );
    const beforeData = await beforeNda.json();
    expect(beforeData.items[0].nda_signed).toBe(false);
    expect(beforeData.items[0].preview_available).toBe(false);
    expect(beforeData.items[0].watermark_text).toBeNull();
    expect(beforeData.items[0].cad_locked).toBe(true);
    expect(beforeData.items[0].cad_file_ref).toBeNull();

    // Creating PO before NDA is blocked
    const poBeforeNda = await ordersPost(
      new Request("http://localhost/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: eksportir },
        body: JSON.stringify({
          catalog_item_id: newItem.id,
          qty: 12,
          agreed_price_idr: 3000000,
          target_delivery_date: "2027-04-15",
        }),
      })
    );
    expect(poBeforeNda.status).toBe(403);

    // Sign NDA -> watermarked preview enabled, CAD still locked pre-PO
    const ndaRes = await ndaPost(
      new Request(`http://localhost/api/catalog/${newItem.id}/nda`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: eksportir },
        body: JSON.stringify({ accepted: true }),
      }),
      { params: Promise.resolve({ id: newItem.id }) }
    );
    expect(ndaRes.status).toBe(201);
    const ndaData = await ndaRes.json();
    expect(ndaData.watermark_text).toContain("eksportir@kriyaekspor.id");
    expect(ndaData.cad_locked).toBe(true);
    expect(ndaData.analog_hole_notice).toContain("pemotretan layar fisik");

    // Create RFQ -> CAD MUST remain locked until workshop/koperasi confirms!
    const poRes = await ordersPost(
      new Request("http://localhost/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: eksportir },
        body: JSON.stringify({
          catalog_item_id: newItem.id,
          qty: 12,
          agreed_price_idr: 36000000,
          target_delivery_date: "2027-04-15",
        }),
      })
    );
    expect(poRes.status).toBe(201);
    const createdOrder = (await poRes.json()).order;
    expect(createdOrder.status).toBe("RFQ");
    expect(createdOrder.cad_unlocked).toBe(0);

    const whileRfq = await catalogGet(
      new Request(`http://localhost/api/catalog?id=${newItem.id}`, {
        headers: { cookie: eksportir },
      })
    );
    const whileRfqData = await whileRfq.json();
    expect(whileRfqData.items[0].cad_locked).toBe(true);

    // Buyer cannot self-confirm own RFQ to bypass CAD lock
    const selfConfirm = await ordersPatch(
      new Request("http://localhost/api/orders", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: eksportir },
        body: JSON.stringify({
          id: createdOrder.id,
          expected_version: 1,
          status: "Dikonfirmasi",
        }),
      })
    );
    expect(selfConfirm.status).toBe(403);

    // Workshop confirms PO -> CAD unlocks with real /api/media/ download link
    const confirmRes = await ordersPatch(
      new Request("http://localhost/api/orders", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({
          id: createdOrder.id,
          expected_version: 1,
          status: "Dikonfirmasi",
        }),
      })
    );
    expect(confirmRes.status).toBe(200);

    const afterPo = await catalogGet(
      new Request(`http://localhost/api/catalog?id=${newItem.id}`, {
        headers: { cookie: eksportir },
      })
    );
    const afterPoData = await afterPo.json();
    expect(afterPoData.items[0].cad_locked).toBe(false);
    expect(afterPoData.items[0].cad_download_url).toContain("/api/media/");
  });

  it("enforces optimistic concurrency 409 Conflict and updates MOV-1 on QC", async () => {
    const eksportir = await loginAs("eksportir@kriyaekspor.id");
    const perajin = await loginAs("perajin@kriyaekspor.id");

    const ordersRes = await ordersGet(
      new Request("http://localhost/api/orders", { headers: { cookie: perajin } })
    );
    expect(ordersRes.status).toBe(200);
    const ordersData = await ordersRes.json();
    const ord01 = ordersData.orders.find(
      (o: { id: string }) => o.id === "ord_01"
    );
    expect(ord01.version).toBe(2);

    // Valid update with expected_version = 2 -> bumps to 3
    const validPatch = await ordersPatch(
      new Request("http://localhost/api/orders", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({
          id: "ord_01",
          expected_version: 2,
          status: "Siap Kirim",
        }),
      })
    );
    expect(validPatch.status).toBe(200);
    const patchedData = await validPatch.json();
    expect(patchedData.order.version).toBe(3);

    // Stale update with expected_version = 2 -> 409 Conflict
    const stalePatch = await ordersPatch(
      new Request("http://localhost/api/orders", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: eksportir },
        body: JSON.stringify({
          id: "ord_01",
          expected_version: 2,
          status: "Selesai",
        }),
      })
    );
    expect(stalePatch.status).toBe(409);
    const conflictBody = await stalePatch.json();
    expect(conflictBody.current_version).toBe(3);

    // Record passing first-pass QC on a fresh confirmed order (ord_03) and verify MOV-1 rises truthfully
    const koperasi = await loginAs("koperasi@kriyaekspor.id");
    const confirmOrd03 = await ordersPatch(
      new Request("http://localhost/api/orders", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: koperasi },
        body: JSON.stringify({
          id: "ord_03",
          expected_version: 1,
          status: "Dikonfirmasi",
        }),
      })
    );
    expect(confirmOrd03.status).toBe(200);

    const movBeforeRes = await movGet(
      new Request("http://localhost/api/dashboard/mov", {
        headers: { cookie: koperasi },
      })
    );
    const movBefore = (await movBeforeRes.json()).movs[0].current_value;

    const qcRes = await qcPost(
      new Request("http://localhost/api/qc", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: koperasi },
        body: JSON.stringify({
          order_id: "ord_03",
          moisture_content_pct: 10.8,
          dimension_pass: true,
          finishing_pass: true,
          evidence_photo_ref: "qc-ord03-pass.jpg",
          notes: "Lolos inspeksi pertama sesuai batas kadar air 11.5%.",
        }),
      })
    );
    expect(qcRes.status).toBe(201);
    const qcData = await qcRes.json();
    expect(qcData.qc.first_pass_result).toBe("PASS");
    expect(qcData.qc.is_first_pass).toBe(1);
    expect(qcData.mov1.first_pass_rate_pct).toBeGreaterThan(movBefore);
  });
});
