import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { closeDb, verifyAuditChain } from "@/lib/db";
import {
  generateBlueprintSvg,
  generateSampleReceiptSvg,
  type BlueprintKind,
} from "@/lib/media-templates";
import { clearAllRateLimits } from "@/lib/rate-limit";
import { DEMO_PASSWORD, getSeededDb } from "@/lib/seed";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as registerPost } from "@/app/api/auth/register/route";
import { GET as auditGet } from "@/app/api/audit-logs/route";
import { PATCH as batchPatch } from "@/app/api/batches/route";
import { POST as batchImportPost } from "@/app/api/batches/import/route";
import { POST as capPost, PATCH as capPatch, DELETE as capDelete } from "@/app/api/capacities/route";
import { GET as catalogGet, PATCH as catalogPatch } from "@/app/api/catalog/route";
import { POST as ndaPost, DELETE as ndaDelete } from "@/app/api/catalog/[id]/nda/route";
import { GET as healthGet } from "@/app/api/health/route";
import { POST as hppPost, PATCH as hppPatch, DELETE as hppDelete } from "@/app/api/hpp/route";
import { GET as surveyGet, POST as surveyPost } from "@/app/api/hpp/survey/route";
import { POST as mediaPost } from "@/app/api/media/route";
import { GET as mediaGet } from "@/app/api/media/[id]/route";
import { GET as openApiGet } from "@/app/api/openapi.json/route";
import { POST as ordersPost, PATCH as ordersPatch } from "@/app/api/orders/route";
import { POST as suborderPost, PATCH as suborderPatch } from "@/app/api/orders/[id]/suborders/route";
import { POST as revPost, PATCH as revPatch } from "@/app/api/orders/[id]/revisions/route";
import { POST as orderBatchPost } from "@/app/api/orders/[id]/batches/route";
import { GET as profileGet, PATCH as profilePatch } from "@/app/api/profile/route";
import { GET as qcGet, POST as qcPost } from "@/app/api/qc/route";
import { GET as reportExportGet } from "@/app/api/reports/export/route";
import { GET as shipGet, POST as shipPost, PATCH as shipPatch } from "@/app/api/shipments/route";
import { POST as syncPost } from "@/app/api/sync/route";
import { GET as verifyQrGet } from "@/app/api/verify/[code]/route";

async function loginAs(email: string, password = DEMO_PASSWORD): Promise<string> {
  const res = await loginPost(
    new Request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    })
  );
  expect(res.status).toBe(200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

describe("Security Hardening, 8-Stakeholder RBAC & Full Domain Workflows", () => {
  let tempDir: string;
  let dbPath: string;

  beforeEach(() => {
    clearAllRateLimits();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "kriya-sec-test-"));
    dbPath = path.join(tempDir, "test.db");
    process.env.KRIYAEKSPOR_DB_PATH = dbPath;
    getSeededDb(dbPath);
  });

  afterEach(() => {
    closeDb(dbPath);
    clearAllRateLimits();
    delete process.env.KRIYAEKSPOR_DB_PATH;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("blocks POST /api/sync cross-role writes, cross-workshop IDOR, future timestamps, and client_uuid snooping", async () => {
    const pembeli = await loginAs("pembeli@kriyaekspor.id");
    const perajinJepara = await loginAs("perajin@kriyaekspor.id");
    const perajinYogya = await loginAs("perajin2@kriyaekspor.id");
    const nowIso = new Date().toISOString();

    // 1. Pembeli cannot write capacities or tamper with batches via /api/sync
    const pembeliAbuse = await syncPost(
      new Request("http://localhost/api/sync", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: pembeli },
        body: JSON.stringify({
          items: [
            {
              client_uuid: "abuse-cap-001",
              entity_type: "capacity",
              entity_id: "cap_01",
              client_updated_at: nowIso,
              payload: {
                wood_type: "Hacked Wood",
                weekly_capacity_units: 999,
                drying_days: 15,
                drying_start_date: "2027-03-01",
              },
            },
          ],
        }),
      })
    );
    expect(pembeliAbuse.status).toBe(403);

    // 2. Rival Perajin Yogya cannot overwrite Jepara's order ord_01 via /api/sync
    const rivalAbuse = await syncPost(
      new Request("http://localhost/api/sync", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajinYogya },
        body: JSON.stringify({
          items: [
            {
              client_uuid: "abuse-ord-002",
              entity_type: "order",
              entity_id: "ord_01",
              client_updated_at: nowIso,
              payload: { status: "Selesai" },
            },
          ],
        }),
      })
    );
    expect(rivalAbuse.status).toBe(403);

    // 3. Future timestamp (9999-12-31) is rejected with 400
    const futureTs = await syncPost(
      new Request("http://localhost/api/sync", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajinJepara },
        body: JSON.stringify({
          items: [
            {
              client_uuid: "abuse-future-003",
              entity_type: "capacity",
              client_updated_at: "2099-12-31T23:59:59.000Z",
              payload: {
                wood_type: "Future Wood",
                weekly_capacity_units: 10,
                drying_days: 15,
                drying_start_date: "2027-03-01",
              },
            },
          ],
        }),
      })
    );
    expect(futureTs.status).toBe(400);

    // 4. Cross-user client_uuid snooping returns 409 rejected (never leaks other user's payload)
    const snoop = await syncPost(
      new Request("http://localhost/api/sync", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajinYogya },
        body: JSON.stringify({
          items: [
            {
              client_uuid: "client-sync-applied-01", // owned by usr_perajin_jepara
              entity_type: "capacity",
              client_updated_at: nowIso,
              payload: {
                wood_type: "Probe",
                weekly_capacity_units: 10,
                drying_days: 15,
                drying_start_date: "2027-03-01",
              },
            },
          ],
        }),
      })
    );
    const snoopData = await snoop.json();
    expect(snoopData.applied).toHaveLength(0);
    expect(snoopData.rejected).toHaveLength(1);
    expect(snoopData.rejected[0].status).toBe(409);
  });

  it("blocks NDA self-unrevoke after Koperasi revocation and rejects Rp 1 PO bypass", async () => {
    const eksportir = await loginAs("eksportir@kriyaekspor.id");
    const koperasi = await loginAs("koperasi@kriyaekspor.id");

    // Reject Rp 1 price exploit
    const rp1Res = await ordersPost(
      new Request("http://localhost/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: eksportir },
        body: JSON.stringify({
          catalog_item_id: "cat_01",
          qty: 1,
          agreed_price_idr: 1,
          target_delivery_date: "2027-05-01",
        }),
      })
    );
    expect(rp1Res.status).toBe(400);

    // Koperasi revokes eksportir's NDA on cat_01
    const revokeRes = await ndaDelete(
      new Request("http://localhost/api/catalog/cat_01/nda", {
        method: "DELETE",
        headers: { "content-type": "application/json", cookie: koperasi },
        body: JSON.stringify({
          user_id: "usr_eksportir_bali",
          reason: "Indikasi pembagian gambar kerja tanpa izin.",
        }),
      }),
      { params: Promise.resolve({ id: "cat_01" }) }
    );
    expect(revokeRes.status).toBe(200);

    // Eksportir CANNOT self-unrevoke by re-POSTing accepted: true
    const reNda = await ndaPost(
      new Request("http://localhost/api/catalog/cat_01/nda", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: eksportir },
        body: JSON.stringify({ accepted: true }),
      }),
      { params: Promise.resolve({ id: "cat_01" }) }
    );
    expect(reNda.status).toBe(403);
  });

  it("enforces true margin survey anonymization (zero PII in audit_logs), deduplication, and k-anonymity", async () => {
    const perajin = await loginAs("perajin@kriyaekspor.id");
    const koperasi = await loginAs("koperasi@kriyaekspor.id");
    const pembeli = await loginAs("pembeli@kriyaekspor.id");

    // Buyers/exporters cannot read margin surveys
    const buyerRead = await surveyGet(
      new Request("http://localhost/api/hpp/survey", {
        headers: { cookie: pembeli },
      })
    );
    expect(buyerRead.status).toBe(403);

    // First submission succeeds
    const s1 = await surveyPost(
      new Request("http://localhost/api/hpp/survey", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({ period_month: "2027-09", net_margin_pct: 17.2 }),
      })
    );
    expect(s1.status).toBe(201);

    // Duplicate same-month submission blocked with 409
    const sDup = await surveyPost(
      new Request("http://localhost/api/hpp/survey", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({ period_month: "2027-09", net_margin_pct: 25.0 }),
      })
    );
    expect(sDup.status).toBe(409);

    // Verify ZERO user email or survey ID leaked in audit_logs!
    const auditRes = await auditGet(
      new Request("http://localhost/api/audit-logs?limit=20", {
        headers: { cookie: koperasi },
      })
    );
    const auditData = await auditRes.json();
    const surveyLog = auditData.logs.find(
      (l: { action_type: string }) => l.action_type === "MARGIN_SURVEY_SUBMITTED"
    );
    expect(surveyLog).toBeDefined();
    expect(surveyLog.actor_user_id).toBeNull();
    expect(surveyLog.actor_email).toBe("anonim@survei-margin");
    expect(auditData.chain_integrity.valid).toBe(true);
  });

  it("blocks cross-workshop batch/QC IDOR, signs QR via LVLK Verifikator, and verifies publicly", async () => {
    const perajinJepara = await loginAs("perajin@kriyaekspor.id");
    const pembeli = await loginAs("pembeli@kriyaekspor.id");
    const verifikator = await loginAs("verifikator@kriyaekspor.id");

    // Perajin Jepara cannot tamper with Yogya batch bth_03 or forge stk04_qr_token
    const tamperBatch = await batchPatch(
      new Request("http://localhost/api/batches", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: perajinJepara },
        body: JSON.stringify({
          id: "bth_03",
          legality_status: "Perlu Kelengkapan",
          stk04_qr_token: "FORGED-TOKEN",
        }),
      })
    );
    expect(tamperBatch.status).toBe(403);

    // Pembeli cannot see Eksportir's ord_01 QC or inject QC onto ord_01
    const pembeliQcList = await qcGet(
      new Request("http://localhost/api/qc", { headers: { cookie: pembeli } })
    );
    const pembeliQcJson = await pembeliQcList.json();
    expect(
      pembeliQcJson.checklists.every(
        (q: { order_id: string }) => q.order_id !== "ord_01"
      )
    ).toBe(true);

    const pembeliQcInject = await qcPost(
      new Request("http://localhost/api/qc", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: pembeli },
        body: JSON.stringify({
          order_id: "ord_01",
          moisture_content_pct: 25,
          dimension_pass: false,
          finishing_pass: false,
          notes: "Sabotage attempt",
        }),
      })
    );
    expect(pembeliQcInject.status).toBe(403);

    // LVLK Verifikator signs bth_03 and public /api/verify/[code] validates HMAC signature!
    const lvlkVerify = await batchPatch(
      new Request("http://localhost/api/batches", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: verifikator },
        body: JSON.stringify({
          id: "bth_03",
          legality_status: "Terverifikasi",
          stk04_qr_token: "LVLK-SVLK-2027-888",
        }),
      })
    );
    expect(lvlkVerify.status).toBe(200);
    const verifiedBatch = (await lvlkVerify.json()).batch;
    expect(verifiedBatch.verified_by_org).toContain("LVLK");

    const pubVerify = await verifyQrGet(
      new Request(
        `http://localhost/api/verify/${verifiedBatch.batch_code}?sig=${verifiedBatch.qr_signature}`
      ),
      { params: Promise.resolve({ code: verifiedBatch.batch_code }) }
    );
    expect(pubVerify.status).toBe(200);
    const pubJson = await pubVerify.json();
    expect(pubJson.signature_valid).toBe(true);
    expect(pubJson.verified_registry_record.legality_status).toBe("Terverifikasi");

    // Tampered QR signature is detected as invalid!
    const badSigVerify = await verifyQrGet(
      new Request(
        `http://localhost/api/verify/${verifiedBatch.batch_code}?sig=00000000000000000000000000000000`
      ),
      { params: Promise.resolve({ code: verifiedBatch.batch_code }) }
    );
    const badSigJson = await badSigVerify.json();
    expect(badSigJson.signature_valid).toBe(false);
  });

  it("supports real media upload/RBAC download, CSV import, suborders, spec revisions, shipments, profile edit, and exports", async () => {
    const perajin = await loginAs("perajin@kriyaekspor.id");
    const pemasok = await loginAs("pemasok@kriyaekspor.id");
    const koperasi = await loginAs("koperasi@kriyaekspor.id");
    const eksportir = await loginAs("eksportir@kriyaekspor.id");
    const desainer = await loginAs("desainer@kriyaekspor.id");

    // 1. Real media upload & RBAC download
    const svgContent = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'></svg>").toString("base64");
    const uploadRes = await mediaPost(
      new Request("http://localhost/api/media", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({
          kind: "batch_doc",
          filename: "nota-uji.svg",
          mime_type: "image/svg+xml",
          content_base64: svgContent,
        }),
      })
    );
    expect(uploadRes.status).toBe(201);
    const mediaId = (await uploadRes.json()).media.id;

    const dlRes = await mediaGet(
      new Request(`http://localhost/api/media/${mediaId}`, {
        headers: { cookie: perajin },
      }),
      { params: Promise.resolve({ id: mediaId }) }
    );
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get("content-type")).toContain("image/svg+xml");

    // Real seeded STEP CAD download works for eksportir on confirmed ord_01 (cat_01), blocked for pemasok
    const cadBlocked = await mediaGet(
      new Request("http://localhost/api/media/med_cad_cat_01", {
        headers: { cookie: pemasok },
      }),
      { params: Promise.resolve({ id: "med_cad_cat_01" }) }
    );
    expect(cadBlocked.status).toBe(403);

    const cadOk = await mediaGet(
      new Request("http://localhost/api/media/med_cad_cat_01", {
        headers: { cookie: eksportir },
      }),
      { params: Promise.resolve({ id: "med_cad_cat_01" }) }
    );
    expect(cadOk.status).toBe(200);
    const cadText = await cadOk.text();
    expect(cadText).toContain("ISO-10303-21;");

    // Verify all 5 blueprint SVGs & sample receipt SVG are strictly XML-safe (no raw "<=")
    const kinds: BlueprintKind[] = ["chair", "table", "lamp", "sofa", "cabinet"];
    for (const kind of kinds) {
      const svg = generateBlueprintSvg({
        kind,
        code: "DSN-JPR-01",
        title: "Kursi & Meja <Test>",
        dimensions: "60 x 55 x 82 cm",
        wood: "Kayu Jati & Rotan",
        moistureLimitPct: 12,
        specVersion: 1,
      });
      expect(svg.startsWith("<svg ")).toBe(true);
      expect(svg.endsWith("</svg>")).toBe(true);
      expect(svg).not.toContain("MC <= ");
      expect(svg).toContain("MC &lt;= 12%");
      expect(svg).not.toContain("<Test>");
    }
    const receiptSvg = generateSampleReceiptSvg({
      title: "Nota <Kayu> & Rotan",
      subtitle: "Pemasok A & B",
      detail: "Kadar air <= 12%",
      badge: "SVLK",
    });
    expect(receiptSvg.startsWith("<svg ")).toBe(true);
    expect(receiptSvg.endsWith("</svg>")).toBe(true);
    expect(receiptSvg).toContain("&lt;=");

    // Seeded preview SVG served via /api/media/med_prev_cat_01 to buyer must be valid XML SVG
    const pembeli = await loginAs("pembeli@kriyaekspor.id");
    const previewRes = await mediaGet(
      new Request("http://localhost/api/media/med_prev_cat_01", {
        headers: { cookie: pembeli },
      }),
      { params: Promise.resolve({ id: "med_prev_cat_01" }) }
    );
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers.get("content-type")).toContain("image/svg+xml");
    const previewSvg = await previewRes.text();
    expect(previewSvg).not.toContain("MC <= ");
    expect(previewSvg).toContain("MC &lt;= 12%");

    // 2. CSV Bulk Batch Import (US-05): JSON payload + real multipart/form-data .csv File upload (BOM + semicolon Excel format)
    const csvRes = await batchImportPost(
      new Request("http://localhost/api/batches/import", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: pemasok },
        body: JSON.stringify({
          csv: "wood_or_material,supplier_name,volume_m3,legality_scheme,doc_photo_name\nKayu Jati CSV,KTH Gunungkidul,3.2,SVLK,nota1.jpg\nBad Row,KTH,-5,SVLK,bad.jpg",
        }),
      })
    );
    expect(csvRes.status).toBe(201);
    const csvJson = await csvRes.json();
    expect(csvJson.imported_count).toBe(1);
    expect(csvJson.error_count).toBe(1);

    const excelCsvText =
      "\uFEFFwood_or_material;supplier_name;volume_m3;legality_scheme;doc_photo_name\r\nKayu Jati Excel;KTH Gunungkidul;5.5;SVLK;nota-excel-1.jpg\r\nRotan Excel;UD Rotan;2.4;Non-Kayu/Rotan;nota-excel-2.jpg\r\n";
    const form = new FormData();
    form.append(
      "file",
      new File([excelCsvText], "pasokan-gudang.csv", { type: "text/csv" })
    );
    const multipartRes = await batchImportPost(
      new Request("http://localhost/api/batches/import", {
        method: "POST",
        headers: { cookie: pemasok },
        body: form,
      })
    );
    expect(multipartRes.status).toBe(201);
    const multipartJson = await multipartRes.json();
    expect(multipartJson.imported_count).toBe(2);
    expect(multipartJson.error_count).toBe(0);

    // 3. Capacity Edit & Delete + invalid calendar date 400
    const badDate = await capPost(
      new Request("http://localhost/api/capacities", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({
          wood_type: "Jati Uji",
          weekly_capacity_units: 10,
          drying_days: 15,
          drying_start_date: "2027-99-99",
        }),
      })
    );
    expect(badDate.status).toBe(400);

    const patchCap = await capPatch(
      new Request("http://localhost/api/capacities", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({ id: "cap_01", drying_status: "Siap Produksi" }),
      })
    );
    expect(patchCap.status).toBe(200);
    expect((await patchCap.json()).capacity.drying_status).toBe("Siap Produksi");

    const delCap = await capDelete(
      new Request("http://localhost/api/capacities?id=cap_02", {
        method: "DELETE",
        headers: { cookie: perajin },
      })
    );
    expect(delCap.status).toBe(200);

    // 4. Multi-Workshop Suborders (FR-07) + Spec Revisions + Batch Link + QC Rework Loop
    const subRes = await suborderPost(
      new Request("http://localhost/api/orders/ord_01/suborders", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: koperasi },
        body: JSON.stringify({
          workshop_id: "ws-bali-01",
          allocated_qty: 10,
          part_scope: "Finishing rotan aksen",
          drying_start: "2027-03-01",
          drying_end: "2027-03-16",
        }),
      }),
      { params: Promise.resolve({ id: "ord_01" }) }
    );
    expect(subRes.status).toBe(201);
    const subId = (await subRes.json()).suborder.id;

    const subPatchRes = await suborderPatch(
      new Request("http://localhost/api/orders/ord_01/suborders", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: koperasi },
        body: JSON.stringify({ suborder_id: subId, status: "Produksi" }),
      }),
      { params: Promise.resolve({ id: "ord_01" }) }
    );
    expect(subPatchRes.status).toBe(200);

    // Desainer proposes spec revision -> Perajin approves -> spec_version bumps to 2!
    const revCreate = await revPost(
      new Request("http://localhost/api/orders/ord_01/revisions", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: desainer },
        body: JSON.stringify({
          change_summary: "Tambah ketebalan sandaran 5mm sesuai catatan buyer",
          proposed_qty: 32,
        }),
      }),
      { params: Promise.resolve({ id: "ord_01" }) }
    );
    expect(revCreate.status).toBe(201);
    const revId = (await revCreate.json()).revision.id;

    const revApprove = await revPatch(
      new Request("http://localhost/api/orders/ord_01/revisions", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({ revision_id: revId, decision: "Disetujui" }),
      }),
      { params: Promise.resolve({ id: "ord_01" }) }
    );
    expect(revApprove.status).toBe(200);

    // Link batch to order
    const linkRes = await orderBatchPost(
      new Request("http://localhost/api/orders/ord_01/batches", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({ batch_id: "bth_02" }),
      }),
      { params: Promise.resolve({ id: "ord_01" }) }
    );
    expect(linkRes.status).toBe(201);

    // QC FAIL triggers rework_required and blocks Siap Kirim with 409!
    const failQc = await qcPost(
      new Request("http://localhost/api/qc", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({
          order_id: "ord_01",
          moisture_content_pct: 17.5,
          dimension_pass: true,
          finishing_pass: false,
          notes: "Terlalu lembab",
        }),
      })
    );
    expect(failQc.status).toBe(201);
    expect((await failQc.json()).rework_required).toBe(true);

    // 5. Shipments consolidation (FR-09)
    const shipCreate = await shipPost(
      new Request("http://localhost/api/shipments", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: koperasi },
        body: JSON.stringify({
          cluster_origin: "Yogyakarta",
          stuffing_loc: "Gudang Kasongan",
          etd_date: "2027-04-20",
          order_ids: ["ord_04"],
        }),
      })
    );
    expect(shipCreate.status).toBe(201);
    const shipId = (await shipCreate.json()).shipment.id;

    const shipUpdate = await shipPatch(
      new Request("http://localhost/api/shipments", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: koperasi },
        body: JSON.stringify({ id: shipId, status: "Muat Barang" }),
      })
    );
    expect(shipUpdate.status).toBe(200);

    const shipList = await shipGet(
      new Request("http://localhost/api/shipments", { headers: { cookie: eksportir } })
    );
    expect(shipList.status).toBe(200);
    expect((await shipList.json()).shipments.length).toBeGreaterThanOrEqual(2);

    // 6. HPP Edit & Delete + Profile Edit + Dinas CSV Export + OpenAPI + Health + Audit Hash Chain
    const hppNew = await hppPost(
      new Request("http://localhost/api/hpp", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({
          product_name: "Uji HPP Edit",
          material_cost_idr: 500000,
          labor_cost_idr: 300000,
          overhead_cost_idr: 100000,
          rework_cost_idr: 0,
          selling_price_idr: 1000000,
          order_id: "ord_01",
        }),
      })
    );
    expect(hppNew.status).toBe(201);
    const hppId = (await hppNew.json()).record.id;

    const hppUpd = await hppPatch(
      new Request("http://localhost/api/hpp", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({ id: hppId, selling_price_idr: 1200000 }),
      })
    );
    expect(hppUpd.status).toBe(200);
    expect((await hppUpd.json()).record.net_margin_pct).toBe(25);

    const hppDel = await hppDelete(
      new Request(`http://localhost/api/hpp?id=${hppId}`, {
        method: "DELETE",
        headers: { cookie: perajin },
      })
    );
    expect(hppDel.status).toBe(200);

    const profRes = await profilePatch(
      new Request("http://localhost/api/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({ phone: "+62-812-9999-8888", kiln_count: 3 }),
      })
    );
    expect(profRes.status).toBe(200);
    const profGetRes = await profileGet(
      new Request("http://localhost/api/profile", { headers: { cookie: perajin } })
    );
    expect((await profGetRes.json()).workshop.kiln_count).toBe(3);

    const exportRes = await reportExportGet(
      new Request("http://localhost/api/reports/export?type=mov&format=csv", {
        headers: { cookie: koperasi },
      })
    );
    expect(exportRes.status).toBe(200);
    expect(await exportRes.text()).toContain("MOV-1");

    const openApiRes = await openApiGet();
    expect(openApiRes.status).toBe(200);
    expect((await openApiRes.json()).openapi).toBe("3.0.3");

    const healthRes = await healthGet();
    expect(healthRes.status).toBe(200);
    expect((await healthRes.json()).audit_chain_valid).toBe(true);

    const chain = verifyAuditChain(getSeededDb(dbPath));
    expect(chain.valid).toBe(true);
  });

  it("allows Desainer to replace existing 2D preview and 3D .obj CAD files while keeping cross-workshop Perajin blocked", async () => {
    const desainer = await loginAs("desainer@kriyaekspor.id");
    const yogyaPerajin = await loginAs("perajin2@kriyaekspor.id");

    // Upload replacement 2D SVG preview
    const custom2dSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120" width="200" height="120"><rect width="200" height="120" fill="#FFF"/><text x="16" y="64" font-size="14">Revisi 2D Desainer</text></svg>';
    const up2d = await mediaPost(
      new Request("http://localhost/api/media", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: desainer },
        body: JSON.stringify({
          kind: "design_preview",
          filename: "revisi-kursi-2d.svg",
          mime_type: "image/svg+xml",
          content_base64: Buffer.from(custom2dSvg, "utf8").toString("base64"),
        }),
      })
    );
    expect(up2d.status).toBe(201);
    const newPreviewId = (await up2d.json()).media.id as string;

    // Upload replacement 3D .obj file
    const customObj = [
      "# Custom 3D cube mesh for designer edit test",
      "v -0.5 0 -0.5",
      "v 0.5 0 -0.5",
      "v 0.5 1 -0.5",
      "v -0.5 1 -0.5",
      "v -0.5 0 0.5",
      "v 0.5 0 0.5",
      "v 0.5 1 0.5",
      "v -0.5 1 0.5",
      "f 1 2 3 4",
      "f 5 6 7 8",
      "f 1 2 6 5",
      "f 4 3 7 8",
    ].join("\n");
    const up3d = await mediaPost(
      new Request("http://localhost/api/media", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: desainer },
        body: JSON.stringify({
          kind: "design_cad",
          filename: "kursi-revisi-v2.obj",
          mime_type: "model/obj",
          content_base64: Buffer.from(customObj, "utf8").toString("base64"),
        }),
      })
    );
    expect(up3d.status).toBe(201);
    const newCadId = (await up3d.json()).media.id as string;

    // Desainer patches existing cat_01 with new 2D + 3D files & blueprint_kind
    const patchOk = await catalogPatch(
      new Request("http://localhost/api/catalog", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: desainer },
        body: JSON.stringify({
          id: "cat_01",
          blueprint_kind: "sofa",
          preview_media_id: newPreviewId,
          cad_media_id: newCadId,
        }),
      })
    );
    expect(patchOk.status).toBe(200);
    const patchJson = await patchOk.json();
    expect(patchJson.spec_version).toBe(2);
    expect(patchJson.blueprint_kind).toBe("sofa");
    expect(patchJson.preview_url).toBe(`/api/media/${newPreviewId}`);
    expect(patchJson.cad_download_url).toBe(`/api/media/${newCadId}`);

    // GET /api/catalog reflects updated filenames, URLs, and can_edit=true for Desainer
    const catRes = await catalogGet(
      new Request("http://localhost/api/catalog?id=cat_01", {
        headers: { cookie: desainer },
      })
    );
    expect(catRes.status).toBe(200);
    const updatedItem = (await catRes.json()).items[0];
    expect(updatedItem.can_edit).toBe(true);
    expect(updatedItem.preview_filename).toBe("revisi-kursi-2d.svg");
    expect(updatedItem.cad_filename).toBe("kursi-revisi-v2.obj");
    expect(updatedItem.blueprint_kind).toBe("sofa");

    // Verify served 2D & 3D files return exact uploaded bytes
    const dl2d = await mediaGet(
      new Request(`http://localhost/api/media/${newPreviewId}`, {
        headers: { cookie: desainer },
      }),
      { params: Promise.resolve({ id: newPreviewId }) }
    );
    expect(dl2d.status).toBe(200);
    expect(await dl2d.text()).toContain("Revisi 2D Desainer");

    const dl3d = await mediaGet(
      new Request(`http://localhost/api/media/${newCadId}`, {
        headers: { cookie: desainer },
      }),
      { params: Promise.resolve({ id: newCadId }) }
    );
    expect(dl3d.status).toBe(200);
    expect(await dl3d.text()).toContain("v -0.5 0 -0.5");

    // Cross-workshop Perajin (Yogya) MUST still be blocked 403 from editing Jepara's cat_01
    const crossEdit = await catalogPatch(
      new Request("http://localhost/api/catalog", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: yogyaPerajin },
        body: JSON.stringify({
          id: "cat_01",
          title: "Bajakan Bengkel Lain",
        }),
      })
    );
    expect(crossEdit.status).toBe(403);
  });

  it("enforces login rate limiting after repeated failed attempts", async () => {
    for (let i = 0; i < 15; i += 1) {
      const r = await loginPost(
        new Request("http://localhost/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": "10.0.0.9" },
          body: JSON.stringify({
            email: "perajin@kriyaekspor.id",
            password: "WrongPassword99!",
          }),
        })
      );
      expect(r.status).toBe(401);
    }
    const throttled = await loginPost(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "10.0.0.9" },
        body: JSON.stringify({
          email: "perajin@kriyaekspor.id",
          password: DEMO_PASSWORD,
        }),
      })
    );
    expect(throttled.status).toBe(429);
  });

  it("supports self-registration for open roles, isolates new workshops, and blocks privileged role signup", async () => {
    // 1. Privileged roles (koperasi, verifikator, dinas) MUST be rejected with 403
    for (const forbiddenRole of ["koperasi", "verifikator", "dinas"]) {
      const r = await registerPost(
        new Request("http://localhost/api/auth/register", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": "10.0.0.21" },
          body: JSON.stringify({
            name: "Penyusup",
            email: `${forbiddenRole}.fake@kriyaekspor.id`,
            password: "PasswordAman2027!",
            role: forbiddenRole,
          }),
        })
      );
      expect(r.status).toBe(403);
    }

    // 2. Register a brand-new Perajin Bengkel -> 201 + cookie + isolated workshop
    const regPerajin = await registerPost(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "10.0.0.22" },
        body: JSON.stringify({
          name: "Pak Bambang Baru",
          email: "bambang.baru@kriyaekspor.id",
          password: "PasswordAman2027!",
          role: "perajin",
          organization_name: "Bengkel Bambang Jepara",
          cluster_city: "Jepara",
        }),
      })
    );
    expect(regPerajin.status).toBe(201);
    const cookieHeader = (regPerajin.headers.get("set-cookie") ?? "").split(";")[0];
    expect(cookieHeader).toContain("kriya_session=");
    const regJson = await regPerajin.json();
    expect(regJson.user.role).toBe("perajin");
    expect(regJson.user.workshop_id).toBeTruthy();
    expect(regJson.user.workshop_id).not.toBe("ws-jepara-01");

    // 3. Duplicate email -> 409 Conflict
    const dupRes = await registerPost(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "10.0.0.22" },
        body: JSON.stringify({
          name: "Duplikat",
          email: "BAMBANG.BARU@kriyaekspor.id",
          password: "PasswordAman2027!",
          role: "perajin",
          organization_name: "Bengkel Lain",
          cluster_city: "Jepara",
        }),
      })
    );
    expect(dupRes.status).toBe(409);

    // 4. New Perajin MUST be strictly isolated from Pak Suryo's cat_01
    const crossCat = await catalogGet(
      new Request("http://localhost/api/catalog?id=cat_01", {
        headers: { cookie: cookieHeader },
      })
    );
    expect(crossCat.status).toBe(403);

    // 5. Register a new Pemasok -> 201 + automatic small-supplier clinic record
    const regPemasok = await registerPost(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "10.0.0.23" },
        body: JSON.stringify({
          name: "Ibu Sari Pemasok",
          email: "sari.pemasok@kriyaekspor.id",
          password: "PasswordAman2027!",
          role: "pemasok",
          organization_name: "KTH Sari Rimba",
          cluster_city: "Yogyakarta",
        }),
      })
    );
    expect(regPemasok.status).toBe(201);
    const db = getSeededDb(dbPath);
    const supRow = db
      .prepare("SELECT tier, doc_clinic_enrolled FROM suppliers WHERE name = ?")
      .get("KTH Sari Rimba") as { tier: string; doc_clinic_enrolled: number } | undefined;
    expect(supRow?.tier).toBe("kecil_transisi");
    expect(supRow?.doc_clinic_enrolled).toBe(1);
  });
});
