// VietQR codes drawn locally: the payload never leaves the device.
import { useMemo } from "react";
import { encode } from "uqr";

const BORDER = 4;

function modules(payload: string): boolean[][] {
  return encode(payload, { ecc: "M", border: BORDER }).data;
}

/** One SVG path for every dark module, so the code stays crisp at any size. */
function pathOf(data: boolean[][]): string {
  let d = "";
  data.forEach((row, y) => {
    row.forEach((on, x) => {
      if (on) d += `M${x} ${y}h1v1h-1z`;
    });
  });
  return d;
}

/** A QR code, dark on white in both themes (banking apps scan that best). */
export function QrCode({ payload, label, size = 200 }: { payload: string; label: string; size?: number }) {
  const { n, d } = useMemo(() => {
    const data = modules(payload);
    return { n: data.length, d: pathOf(data) };
  }, [payload]);
  return (
    <svg
      className="qr"
      role="img"
      aria-label={label}
      viewBox={`0 0 ${n} ${n}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
    >
      <rect width={n} height={n} fill="#ffffff" />
      <path d={d} fill="#1e1e2d" />
    </svg>
  );
}

const PNG_SCALE = 8;

/** The same code as a PNG file, for the device share sheet. */
export async function qrPng(payload: string): Promise<File> {
  const data = modules(payload);
  const n = data.length;
  const canvas = document.createElement("canvas");
  const scale = PNG_SCALE;
  canvas.width = canvas.height = n * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#1e1e2d";
  data.forEach((row, y) => row.forEach((on, x) => on && ctx.fillRect(x * scale, y * scale, scale, scale)));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("no png");
  return new File([blob], "ma-qr.png", { type: "image/png" });
}
