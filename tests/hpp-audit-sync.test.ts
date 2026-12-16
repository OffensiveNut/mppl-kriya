import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { closeDb, getDb } from "@/lib/db";
import { DEMO_PASSWORD, getSeededDb } from "@/lib/seed";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as hppGet, POST as hppPost } from "@/app/api/hpp/route";
import {
  GET as surveyGet,
  POST as surveyPost,
} from "@/app/api/hpp/survey/route";
import {
  GET as auditGet,
  DELETE as auditDelete,
} from "@/app/api/audit-logs/route";
import {
  GET as syncGet,
  POST as syncPost,
  PATCH as syncPatch,
} from "@/app/api/sync/route";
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

describe("HPP Owner Isolation, Immutable Audit Logs, Margin Survey & Offline Sync", () => {
  let tempDir: string;
  let dbPath: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "kriya-hpp-sync-test-"));
    dbPath = path.join(tempDir, "test.db");
    process.env.KRIYAEKSPOR_DB_PATH = dbPath;
    getSeededDb(dbPath);
  });

  afterEach(() => {
    closeDb(dbPath);
    delete process.env.KRIYAEKSPOR_DB_PATH;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("isolates HPP strictly to owning perajin and logs every denied attempt to immutable audit_logs", async () => {
    const perajinJepara = await loginAs("perajin@kriyaekspor.id");
    const perajinYogya = await loginAs("perajin2@kriyaekspor.id");
    const koperasi = await loginAs("koperasi@kriyaekspor.id");
    const eksportir = await loginAs("eksportir@kriyaekspor.id");

    // Owner reads own HPP
    const ownerRes = await hppGet(
      new Request("http://localhost/api/hpp", {
        headers: { cookie: perajinJepara },
      })
    );
    expect(ownerRes.status).toBe(200);
    const ownerData = await ownerRes.json();
    expect(ownerData.workshop_id).toBe("ws-jepara-01");
    expect(ownerData.records.length).toBeGreaterThanOrEqual(2);

    // Owner writes new HPP
    const createHpp = await hppPost(
      new Request("http://localhost/api/hpp", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajinJepara },
        body: JSON.stringify({
          product_name: "Nakas Jati Minimalis",
          material_cost_idr: 500000,
          labor_cost_idr: 250000,
          overhead_cost_idr: 100000,
          rework_cost_idr: 0,
          selling_price_idr: 1000000,
        }),
      })
    );
    expect(createHpp.status).toBe(201);
    const createdHpp = await createHpp.json();
    expect(createdHpp.record.total_hpp_idr).toBe(850000);
    expect(createdHpp.record.net_margin_pct).toBe(15);

    // Cross-workshop HPP access denied
    const crossRes = await hppGet(
      new Request("http://localhost/api/hpp?workshop_id=ws-jepara-01", {
        headers: { cookie: perajinYogya },
      })
    );
    expect(crossRes.status).toBe(403);

    // Koperasi and Eksportir denied raw HPP access
    const kopRes = await hppGet(
      new Request("http://localhost/api/hpp", { headers: { cookie: koperasi } })
    );
    expect(kopRes.status).toBe(403);
    const kopBody = await kopRes.json();
    expect(kopBody.raw_hpp_exposed).toBe(false);
    expect(kopBody.records).toBeUndefined();

    const expRes = await hppGet(
      new Request("http://localhost/api/hpp", { headers: { cookie: eksportir } })
    );
    expect(expRes.status).toBe(403);

    // Audit logs show denied attempts & cannot be deleted via API or SQL
    const auditRes = await auditGet(
      new Request("http://localhost/api/audit-logs", {
        headers: { cookie: perajinJepara },
      })
    );
    expect(auditRes.status).toBe(200);
    const auditData = await auditRes.json();
    const deniedEvents = auditData.logs.filter(
      (l: { outcome: string; action_type: string }) =>
        l.outcome === "DENIED" && l.action_type === "HPP_ACCESS_DENIED"
    );
    expect(deniedEvents.length).toBeGreaterThanOrEqual(2);

    const deleteAttempt = await auditDelete();
    expect(deleteAttempt.status).toBe(405);

    const db = getDb(dbPath);
    expect(() => db.prepare("DELETE FROM audit_logs").run()).toThrow(
      /immutable/i
    );
  });

  it("accepts anonymized monthly margin survey without raw HPP and updates MOV-6", async () => {
    const perajinJepara = await loginAs("perajin@kriyaekspor.id");
    const koperasi = await loginAs("koperasi@kriyaekspor.id");

    // Reject raw cost fields in margin survey
    const leakedRes = await surveyPost(
      new Request("http://localhost/api/hpp/survey", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajinJepara },
        body: JSON.stringify({
          period_month: "2027-03",
          net_margin_pct: 16.5,
          material_cost_idr: 500000,
        }),
      })
    );
    expect(leakedRes.status).toBe(400);

    // Submit valid anonymized survey
    const okSurvey = await surveyPost(
      new Request("http://localhost/api/hpp/survey", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajinJepara },
        body: JSON.stringify({
          period_month: "2027-03",
          net_margin_pct: 18.0,
        }),
      })
    );
    expect(okSurvey.status).toBe(201);
    const subData = await okSurvey.json();
    expect(subData.submission.anonymized).toBe(true);

    // Koperasi sees anonymized aggregate only
    const aggRes = await surveyGet(
      new Request("http://localhost/api/hpp/survey", {
        headers: { cookie: koperasi },
      })
    );
    expect(aggRes.status).toBe(200);
    const aggData = await aggRes.json();
    expect(aggData.raw_hpp_exposed).toBe(false);
    expect(aggData.count).toBe(5);
    expect(aggData.average_margin_pct).toBeGreaterThan(14.5);

    const movRes = await movGet(
      new Request("http://localhost/api/dashboard/mov", {
        headers: { cookie: koperasi },
      })
    );
    const movData = await movRes.json();
    const mov6 = movData.movs.find((m: { code: string }) => m.code === "MOV-6");
    expect(mov6.current_value).toBe(aggData.average_margin_pct);
  });

  it("processes offline LWW sync queue, deduplicates client_uuid, and resolves conflicts via koperasi", async () => {
    const perajin = await loginAs("perajin@kriyaekspor.id");
    const koperasi = await loginAs("koperasi@kriyaekspor.id");

    const clientUuidNew = "offline-cap-uuid-001";
    const clientUuidConflict = "offline-cap-conflict-002";

    const pushRes = await syncPost(
      new Request("http://localhost/api/sync", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({
          items: [
            {
              client_uuid: clientUuidNew,
              entity_type: "capacity",
              client_updated_at: "2027-02-21T09:00:00.000Z",
              payload: {
                wood_type: "Kayu Jati Luring",
                weekly_capacity_units: 16,
                drying_days: 15,
                drying_start_date: "2027-02-22",
                notes: "Dicatat saat luring",
              },
            },
            {
              client_uuid: clientUuidConflict,
              entity_type: "order",
              entity_id: "ord_01", // server version is 2
              base_version: 1, // stale -> routes to conflict queue
              client_updated_at: "2027-02-21T09:05:00.000Z",
              payload: {
                status: "Produksi",
                qty: 35,
              },
            },
          ],
        }),
      })
    );
    expect(pushRes.status).toBe(200);
    const pushData = await pushRes.json();
    expect(pushData.summary.applied_count).toBe(1);
    expect(pushData.summary.conflict_count).toBe(1);

    // Idempotent retry with same client_uuid does not duplicate
    const retryRes = await syncPost(
      new Request("http://localhost/api/sync", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({
          items: [
            {
              client_uuid: clientUuidNew,
              entity_type: "capacity",
              client_updated_at: "2027-02-21T09:00:00.000Z",
              payload: {
                wood_type: "Kayu Jati Luring",
                weekly_capacity_units: 16,
                drying_days: 15,
                drying_start_date: "2027-02-22",
              },
            },
          ],
        }),
      })
    );
    expect(retryRes.status).toBe(200);

    const conflictId = pushData.conflicts[0].id;

    // Non-koperasi cannot resolve conflict
    const deniedResolve = await syncPatch(
      new Request("http://localhost/api/sync", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({ id: conflictId, resolution: "resolved_client" }),
      })
    );
    expect(deniedResolve.status).toBe(403);

    // Koperasi resolves conflict choosing client payload
    const okResolve = await syncPatch(
      new Request("http://localhost/api/sync", {
        method: "PATCH",
        headers: { "content-type": "application/json", cookie: koperasi },
        body: JSON.stringify({ id: conflictId, resolution: "resolved_client" }),
      })
    );
    expect(okResolve.status).toBe(200);
    const resolvedData = await okResolve.json();
    expect(resolvedData.item.status).toBe("resolved_client");

    const syncState = await syncGet(
      new Request("http://localhost/api/sync", { headers: { cookie: koperasi } })
    );
    const syncList = await syncState.json();
    expect(
      syncList.conflicts.some((c: { id: string }) => c.id === conflictId)
    ).toBe(false);
  });

  it("accepts camelCase offline-queue payloads on POST /api/sync", async () => {
    const perajin = await loginAs("perajin@kriyaekspor.id");
    const res = await syncPost(
      new Request("http://localhost/api/sync", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: perajin },
        body: JSON.stringify({
          items: [
            {
              clientId: "camel-client-uuid-101",
              entityType: "capacities",
              action: "create",
              baseVersion: 1,
              clientUpdatedAt: "2027-02-22T10:00:00.000Z",
              payload: {
                wood_type: "Kayu Jati Kiln",
                weekly_capacity_units: 12,
                drying_days: 17,
                drying_start_date: "2027-02-23",
                notes: "Uji camelCase",
              },
            },
          ],
        }),
      })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.appliedCount).toBe(1);
    expect(data.applied[0].clientId).toBe("camel-client-uuid-101");
  });
});
