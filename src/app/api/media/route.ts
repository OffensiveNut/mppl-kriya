import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { recordAuditLog } from "@/lib/db";
import { getSeededDb } from "@/lib/seed";
import { mediaUploadSchema } from "@/lib/validators";

const PHOTO_MAX_BYTES = 350 * 1024;
const CAD_MAX_BYTES = 2 * 1024 * 1024;

const ALLOWED_MIMES: Record<string, string[]> = {
  batch_doc: ["image/jpeg", "image/png", "image/webp", "image/svg+xml", "application/pdf"],
  qc_photo: ["image/jpeg", "image/png", "image/webp", "image/svg+xml"],
  design_preview: ["image/jpeg", "image/png", "image/webp", "image/svg+xml"],
  design_cad: [
    "application/step",
    "model/step",
    "model/obj",
    "model/stl",
    "model/gltf-binary",
    "model/gltf+json",
    "application/dxf",
    "image/vnd.dxf",
    "application/octet-stream",
    "text/plain",
    "application/pdf",
    "image/svg+xml",
  ],
};

function sanitizeFilename(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 140) || "berkas.bin";
}

export async function POST(req: Request) {
  const db = getSeededDb();
  const auth = await requireAuth(req, db);
  if (auth.error) return auth.error;

  let kind: "batch_doc" | "qc_photo" | "design_preview" | "design_cad";
  let filename: string;
  let mimeType: string;
  let buffer: Buffer;

  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) {
      return NextResponse.json(
        { error: "Form unggahan berkas tidak valid." },
        { status: 400 }
      );
    }
    const rawKind = String(form.get("kind") ?? "");
    const file = form.get("file");
    if (
      !["batch_doc", "qc_photo", "design_preview", "design_cad"].includes(rawKind) ||
      !(file instanceof File)
    ) {
      return NextResponse.json(
        { error: "Jenis berkas atau file wajib diisi." },
        { status: 400 }
      );
    }
    kind = rawKind as typeof kind;
    filename = sanitizeFilename(file.name);
    mimeType = file.type || "application/octet-stream";
    buffer = Buffer.from(await file.arrayBuffer());
  } else {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Format JSON unggahan tidak valid." },
        { status: 400 }
      );
    }
    const parsed = mediaUploadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Data berkas tidak valid.", issues: parsed.error.flatten() },
        { status: 400 }
      );
    }
    kind = parsed.data.kind;
    filename = sanitizeFilename(parsed.data.filename);
    mimeType = parsed.data.mime_type.toLowerCase();
    const cleanedBase64 = parsed.data.content_base64.includes(",")
      ? parsed.data.content_base64.split(",")[1] ?? ""
      : parsed.data.content_base64;
    buffer = Buffer.from(cleanedBase64, "base64");
  }

  // Role gates for media kinds
  if (
    (kind === "design_preview" || kind === "design_cad") &&
    !["perajin", "desainer", "koperasi", "eksportir"].includes(auth.user.role)
  ) {
    return NextResponse.json(
      { error: "Peran Anda tidak diizinkan mengunggah berkas desain." },
      { status: 403 }
    );
  }
  if (kind === "qc_photo" && auth.user.role === "pemasok") {
    return NextResponse.json(
      { error: "Pemasok tidak dapat mengunggah foto cek mutu pesanan." },
      { status: 403 }
    );
  }

  const allowed = ALLOWED_MIMES[kind] ?? [];
  if (!allowed.includes(mimeType)) {
    return NextResponse.json(
      {
        error: `Format berkas '${mimeType}' tidak didukung untuk ${kind}.`,
      },
      { status: 400 }
    );
  }

  const maxBytes = kind === "design_cad" ? CAD_MAX_BYTES : PHOTO_MAX_BYTES;
  if (buffer.length === 0 || buffer.length > maxBytes) {
    return NextResponse.json(
      {
        error: `Ukuran berkas harus antara 1 byte sampai ${Math.round(maxBytes / 1024)} KB.`,
      },
      { status: 400 }
    );
  }

  const id = `med_${crypto.randomUUID().slice(0, 10)}`;
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO media_files (
      id, owner_user_id, workshop_id, kind, filename, mime_type, size_bytes, sha256, content_base64, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    auth.user.id,
    auth.user.workshop_id,
    kind,
    filename,
    mimeType,
    buffer.length,
    sha256,
    buffer.toString("base64"),
    now
  );

  recordAuditLog(db, {
    id: `aud_${crypto.randomUUID().slice(0, 8)}`,
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    actionType: "MEDIA_UPLOADED",
    targetTable: "media_files",
    targetId: id,
    outcome: "ALLOWED",
    detail: `Unggah berkas ${kind} (${filename}, ${Math.round(buffer.length / 1024)} KB).`,
    createdAt: now,
  });

  return NextResponse.json(
    {
      media: {
        id,
        kind,
        filename,
        mime_type: mimeType,
        size_bytes: buffer.length,
        sha256,
        url: `/api/media/${id}`,
        created_at: now,
      },
    },
    { status: 201 }
  );
}
