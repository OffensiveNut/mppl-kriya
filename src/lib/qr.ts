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
  disclaimer: string;
}

export interface GeneratedBatchQr {
  payload_json: string;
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

  const [qrPngDataUrl, qrSvg] = await Promise.all([
    QRCode.toDataURL(payloadJson, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 240,
      color: {
        dark: "#1D1815",
        light: "#FFFFFF",
      },
    }),
    QRCode.toString(payloadJson, {
      type: "svg",
      errorCorrectionLevel: "M",
      margin: 2,
      width: 240,
      color: {
        dark: "#1D1815",
        light: "#FFFFFF",
      },
    }),
  ]);

  return {
    payload_json: payloadJson,
    qr_png_data_url: qrPngDataUrl,
    qr_svg: qrSvg,
  };
}
