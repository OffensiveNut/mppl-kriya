"use client";

export interface CompressedMediaResult {
  filename: string;
  mimeType: string;
  base64: string;
  dataUrl: string;
  originalBytes: number;
  compressedBytes: number;
}

const TARGET_MAX_BYTES = 300 * 1024;
const HARD_MAX_BYTES = 350 * 1024;
const CAD_MAX_BYTES = 2 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Gagal membaca berkas dari perangkat."));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Berkas gambar tidak dapat dibaca."));
    img.src = src;
  });
}

function estimateBase64Bytes(base64: string): number {
  const clean = base64.includes(",") ? base64.split(",")[1] ?? "" : base64;
  return Math.floor((clean.length * 3) / 4);
}

/**
 * Compresses raster photos client-side via Canvas to <=300 KB JPEG.
 * Keeps small SVGs/PDFs intact if already <=350 KB.
 */
export async function compressPhotoFile(
  file: File
): Promise<CompressedMediaResult> {
  const originalBytes = file.size;

  // Allow PDF or SVG directly if within size limit
  if (file.type === "application/pdf" || file.type === "image/svg+xml") {
    if (originalBytes > HARD_MAX_BYTES) {
      throw new Error(
        `Ukuran berkas (${Math.round(originalBytes / 1024)} KB) melebihi batas maksimal 350 KB.`
      );
    }
    const dataUrl = await readFileAsDataUrl(file);
    const base64 = dataUrl.split(",")[1] ?? "";
    return {
      filename: file.name,
      mimeType: file.type,
      base64,
      dataUrl,
      originalBytes,
      compressedBytes: originalBytes,
    };
  }

  if (!file.type.startsWith("image/")) {
    throw new Error("Pilih berkas gambar (JPG/PNG/WebP/SVG) atau PDF.");
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  if (originalBytes <= TARGET_MAX_BYTES) {
    return {
      filename: file.name,
      mimeType: file.type,
      base64: rawDataUrl.split(",")[1] ?? "",
      dataUrl: rawDataUrl,
      originalBytes,
      compressedBytes: originalBytes,
    };
  }

  const img = await loadImage(rawDataUrl);
  const maxDim = 1280;
  let width = img.naturalWidth || img.width || 800;
  let height = img.naturalHeight || img.height || 600;
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Perangkat tidak mendukung kompresi foto otomatis.");
  }
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  let quality = 0.72;
  while (estimateBase64Bytes(dataUrl) > TARGET_MAX_BYTES && quality >= 0.35) {
    dataUrl = canvas.toDataURL("image/jpeg", quality);
    quality -= 0.1;
  }

  const compressedBytes = estimateBase64Bytes(dataUrl);
  if (compressedBytes > HARD_MAX_BYTES) {
    throw new Error(
      `Foto masih terlalu besar (${Math.round(compressedBytes / 1024)} KB) setelah kompresi. Ambil ulang dengan resolusi lebih kecil.`
    );
  }

  const outName = file.name.replace(/\.[^.]+$/, "") + ".jpg";
  return {
    filename: outName,
    mimeType: "image/jpeg",
    base64: dataUrl.split(",")[1] ?? "",
    dataUrl,
    originalBytes,
    compressedBytes,
  };
}

export async function readCadOrSpecFile(
  file: File
): Promise<CompressedMediaResult> {
  if (file.size === 0 || file.size > CAD_MAX_BYTES) {
    throw new Error("Ukuran file 3D/CAD maksimal 2 MB.");
  }
  const dataUrl = await readFileAsDataUrl(file);
  const base64 = dataUrl.split(",")[1] ?? "";
  const lower = file.name.toLowerCase();
  const mimeType =
    lower.endsWith(".step") || lower.endsWith(".stp")
      ? "application/step"
      : lower.endsWith(".obj")
        ? "model/obj"
        : lower.endsWith(".stl")
          ? "model/stl"
          : lower.endsWith(".glb")
            ? "model/gltf-binary"
            : lower.endsWith(".gltf")
              ? "model/gltf+json"
              : lower.endsWith(".dxf")
                ? "application/dxf"
                : lower.endsWith(".pdf")
                  ? "application/pdf"
                  : lower.endsWith(".txt")
                    ? "text/plain"
                    : "application/octet-stream";
  return {
    filename: file.name,
    mimeType,
    base64,
    dataUrl,
    originalBytes: file.size,
    compressedBytes: file.size,
  };
}

export async function uploadCompressedMedia(
  kind: "batch_doc" | "qc_photo" | "design_preview" | "design_cad",
  media: CompressedMediaResult
): Promise<{ id: string; url: string; filename: string; size_bytes: number }> {
  const res = await fetch("/api/media", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({
      kind,
      filename: media.filename,
      mime_type: media.mimeType,
      content_base64: media.base64,
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    media?: { id: string; url: string; filename: string; size_bytes: number };
    error?: string;
  };
  if (!res.ok || !json.media) {
    throw new Error(json.error ?? "Gagal mengunggah berkas ke server.");
  }
  return json.media;
}
