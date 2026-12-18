import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole, signQrPayload } from "@/lib/auth";
import { recordAuditLog, withWriteTransaction } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import {
  batchImportRowSchema,
  generateUniqueCode,
  LEGAL_DISCLAIMER,
} from "@/lib/validators";

const MAX_CSV_BYTES = 1024 * 1024;

function parseCsvLines(csvText: string): Array<Record<string, string>> {
  const cleaned = csvText.replace(/^\uFEFF/, "");
  const lines = cleaned
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) return [];

  // Auto-detect semicolon delimiter (common in Indonesian Windows/Excel CSV exports)
  const delimiter =
    lines[0].includes(";") && !lines[0].includes(",") ? ";" : ",";

  const splitRow = (line: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]).map((h) =>
    h.replace(/^\uFEFF/, "").trim().toLowerCase()
  );
  const rows: Array<Record<string, string>> = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitRow(lines[i]);
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rec[h] = cols[idx] ?? "";
    });
    rows.push(rec);
  }
  return rows;
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireRole(["pemasok", "koperasi", "perajin"], req, db);
  if (auth.error) return auth.error;

  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  let rawRows: unknown[] = [];

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) {
      return NextResponse.json(
        { error: "Form unggahan file CSV tidak valid." },
        { status: 400 }
      );
    }
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Pilih file .csv terlebih dahulu sebelum mengimpor." },
        { status: 400 }
      );
    }
    if (file.size === 0 || file.size > MAX_CSV_BYTES) {
      return NextResponse.json(
        { error: "Ukuran file CSV harus antara 1 byte sampai 1 MB." },
        { status: 400 }
      );
    }
    const lowerName = file.name.toLowerCase();
    const lowerType = (file.type || "").toLowerCase();
    const allowedFile =
      lowerName.endsWith(".csv") ||
      lowerName.endsWith(".txt") ||
      lowerType.includes("csv") ||
      lowerType.includes("text") ||
      lowerType.includes("excel");
    if (!allowedFile) {
      return NextResponse.json(
        { error: "Format file harus .csv (dipisahkan koma atau titik koma)." },
        { status: 400 }
      );
    }
    const text = await file.text();
    rawRows = parseCsvLines(text);
  } else {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Format permintaan impor tidak valid." },
        { status: 400 }
      );
    }

    const obj = body as { csv?: string; rows?: unknown[] } | null;
    if (obj && typeof obj.csv === "string" && obj.csv.trim().length > 0) {
      rawRows = parseCsvLines(obj.csv);
    } else if (obj && Array.isArray(obj.rows)) {
      rawRows = obj.rows;
    } else {
      return NextResponse.json(
        {
          error:
            "Unggah file .csv atau sertakan data 'csv' dengan header wood_or_material,supplier_name,volume_m3,legality_scheme,doc_photo_name.",
        },
        { status: 400 }
      );
    }
  }

  if (rawRows.length === 0 || rawRows.length > 200) {
    return NextResponse.json(
      { error: "Jumlah baris impor harus antara 1 sampai 200 baris." },
      { status: 400 }
    );
  }

  const validRows: Array<{
    rowNumber: number;
    data: ReturnType<typeof batchImportRowSchema.parse>;
  }> = [];
  const errors: Array<{ row: number; message: string }> = [];

  rawRows.forEach((raw, idx) => {
    const parsed = batchImportRowSchema.safeParse(raw);
    if (!parsed.success) {
      const firstErr = Object.values(parsed.error.flatten().fieldErrors)
        .flat()
        .join("; ");
      errors.push({
        row: idx + 2,
        message: firstErr || "Format kolom baris tidak valid.",
      });
    } else {
      validRows.push({ rowNumber: idx + 2, data: parsed.data });
    }
  });

  if (validRows.length === 0) {
    return NextResponse.json(
      {
        error: "Tidak ada baris valid yang dapat diimpor.",
        imported_count: 0,
        errors,
      },
      { status: 400 }
    );
  }

  const defaultWorkshop = (db
    .prepare(
      `SELECT id, name, cluster_city FROM workshops
       ORDER BY CASE WHEN id = ? THEN 0 WHEN cluster_city = ? THEN 1 ELSE 2 END
       LIMIT 1`
    )
    .get(auth.user.workshop_id ?? "", auth.user.cluster_city) as
    | { id: string; name: string; cluster_city: string }
    | undefined) ?? {
    id: "ws-jepara-01",
    name: "Bengkel Jati Rahayu Jepara",
    cluster_city: "Jepara",
  };

  const now = new Date().toISOString();
  const importedIds: string[] = [];

  withWriteTransaction(db, () => {
    for (const entry of validRows) {
      let ws = defaultWorkshop;
      if (entry.data.target_workshop_id) {
        const found = db
          .prepare("SELECT id, name, cluster_city FROM workshops WHERE id = ?")
          .get(entry.data.target_workshop_id) as
          | { id: string; name: string; cluster_city: string }
          | undefined;
        if (found) ws = found;
      }

      const id = `bth_${crypto.randomUUID().slice(0, 8)}`;
      const prefix = `BTH-${ws.cluster_city.slice(0, 3).toUpperCase()}-2027`;
      const batchCode = generateUniqueCode(
        db,
        "production_batches",
        "batch_code",
        prefix
      );
      const status =
        entry.data.doc_photo_name.length > 0
          ? "Dalam Pendampingan"
          : "Perlu Kelengkapan";
      const sig = signQrPayload({
        batchCode,
        stk04Token: null,
        legalityStatus: status,
      });

      db.prepare(
        `INSERT INTO production_batches (
          id, batch_code, workshop_id, workshop_name, cluster_city, supplier_name,
          supplier_tier, wood_or_material, volume_m3, legality_scheme, legality_status,
          doc_photo_name, doc_media_id, stk04_qr_token, verified_by_user_id,
          verified_by_org, verified_at, qr_signature, legal_disclaimer,
          client_uuid, version, lww_ts, manual_review, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'menengah_besar', ?, ?, ?, ?, ?, NULL, NULL, NULL, '', NULL, ?, ?, ?, 1, ?, 0, ?, ?, ?)`
      ).run(
        id,
        batchCode,
        ws.id,
        ws.name,
        ws.cluster_city,
        entry.data.supplier_name,
        entry.data.wood_or_material,
        entry.data.volume_m3,
        entry.data.legality_scheme,
        status,
        entry.data.doc_photo_name,
        sig,
        LEGAL_DISCLAIMER,
        id,
        now,
        auth.user.id,
        now,
        now
      );
      importedIds.push(id);
    }

    recordAuditLog(db, {
      id: `aud_${crypto.randomUUID().slice(0, 8)}`,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.user.role,
      actionType: "BATCH_BULK_IMPORTED",
      targetTable: "production_batches",
      targetId: importedIds[0] ?? "bulk",
      outcome: "ALLOWED",
      detail: `Impor massal ${importedIds.length} batch bahan baku (${errors.length} baris dilewati).`,
      createdAt: now,
    });
  });

  return NextResponse.json(
    {
      imported_count: importedIds.length,
      error_count: errors.length,
      imported_ids: importedIds,
      errors,
      legal_disclaimer: LEGAL_DISCLAIMER,
    },
    { status: 201 }
  );
}
