import QRCode from "qrcode";
import { LEGAL_DISCLAIMER } from "./validators";

export interface BatchQrPayload {
  batch_id: string;
  batch_code: string;
  legality_scheme: string;
  legality_status: string;
  workshop_name: string;
  cluster_city: string;
  stk04_qr_token: string | null;
  verified_by_org?: string;
  qr_signature: string;
  verify_url: string;
  disclaimer: string;
}

export interface GeneratedBatchQr {
  payload_json: string;
  verify_url: string;
  qr_png_data_url: string;
  qr_svg: string;
}

export async function generateBatchQr(
  payload: BatchQrPayload
): Promise<GeneratedBatchQr> {
  const fullPayload = {
    ...payload,
    disclaimer: payload.disclaimer || LEGAL_DISCLAIMER,
  };
  const payloadJson = JSON.stringify(fullPayload);
  // Encode scannable verification URL directly so any inspector/customs camera opens /verify/[code]
  const qrContent = payload.verify_url || payloadJson;

  const [qrPngDataUrl, qrSvg] = await Promise.all([
    QRCode.toDataURL(qrContent, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 240,
      color: {
        dark: "#0F172A",
        light: "#FFFFFF",
      },
    }),
    QRCode.toString(qrContent, {
      type: "svg",
      errorCorrectionLevel: "M",
      margin: 2,
      width: 240,
      color: {
        dark: "#0F172A",
        light: "#FFFFFF",
      },
    }),
  ]);

  return {
    payload_json: payloadJson,
    verify_url: payload.verify_url,
    qr_png_data_url: qrPngDataUrl,
    qr_svg: qrSvg,
  };
}

export function buildBatchBundleCsv(batch: {
  batch_code: string;
  workshop_name: string;
  cluster_city: string;
  supplier_name: string;
  wood_or_material: string;
  volume_m3: number;
  legality_scheme: string;
  legality_status: string;
  stk04_qr_token: string | null;
  verified_by_org?: string;
  verify_url: string;
  legal_disclaimer: string;
}): string {
  const escapeCsv = (val: string | number | null | undefined) => {
    const s = String(val ?? "");
    if (s.includes(",") || s.includes('"') || s.includes("\n")) {
      return `"${s.replaceAll('"', '""')}"`;
    }
    return s;
  };
  const headers = [
    "batch_code",
    "workshop_name",
    "cluster_city",
    "supplier_name",
    "wood_or_material",
    "volume_m3",
    "legality_scheme",
    "legality_status",
    "stk04_qr_token",
    "verified_by_org",
    "verify_url",
    "legal_disclaimer",
  ];
  const row = [
    batch.batch_code,
    batch.workshop_name,
    batch.cluster_city,
    batch.supplier_name,
    batch.wood_or_material,
    batch.volume_m3,
    batch.legality_scheme,
    batch.legality_status,
    batch.stk04_qr_token ?? "",
    batch.verified_by_org ?? "",
    batch.verify_url,
    batch.legal_disclaimer,
  ];
  return `${headers.join(",")}\n${row.map(escapeCsv).join(",")}\n`;
}
