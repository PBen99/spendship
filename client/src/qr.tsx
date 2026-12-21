// VietQR codes drawn locally: the payload never leaves the device.
import { useMemo, useState } from "react";
import { encode } from "uqr";
import { Icon } from "./components";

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
const CAPTION_PX = 26;
const CAPTION_GAP = 10;

/**
 * The same code as a PNG file, for the device share sheet. Caption lines (bank, account, name)
 * are written under the code, centred, so the image can be read without scanning.
 */
export async function qrPng(payload: string, caption: string[] = [], name = "ma-qr.png"): Promise<File> {
  const data = modules(payload);
  const n = data.length;
  const scale = PNG_SCALE;
  const side = n * scale;
  const lines = caption.filter(Boolean);
  const textHeight = lines.length ? lines.length * (CAPTION_PX + CAPTION_GAP) + BORDER * scale : 0;
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side + textHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#1e1e2d";
  data.forEach((row, y) => row.forEach((on, x) => on && ctx.fillRect(x * scale, y * scale, scale, scale)));
  if (lines.length) {
    const font = getComputedStyle(document.body).fontFamily || "sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    // The QR's own quiet zone sits above the text, so it starts just under the last module row.
    let y = side - (BORDER - 2) * scale;
    lines.forEach((line, i) => {
      ctx.font = `${i === 0 ? 700 : 500} ${CAPTION_PX}px ${font}`;
      ctx.fillText(line, side / 2, y, side - 2 * scale);
      y += CAPTION_PX + CAPTION_GAP;
    });
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("no png");
  return new File([blob], name, { type: "image/png" });
}

/** Whether the browser's share sheet takes image files (otherwise the image is downloaded). */
function canShareImages(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") return false;
  try {
    return navigator.canShare?.({ files: [new File([""], "x.png", { type: "image/png" })] }) === true;
  } catch {
    return false;
  }
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "Chia sẻ mã QR" / "Tải ảnh mã QR" (spec 027): the user's own code as an image. */
export function ShareQrButton({ payload, caption }: { payload: string; caption: string[] }) {
  const share = useMemo(canShareImages, []);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function run() {
    setFailed(false);
    setBusy(true);
    try {
      const file = await qrPng(payload, caption, "ma-qr-thanh-toan.png");
      if (share) await navigator.share({ files: [file] });
      else download(file);
    } catch (err) {
      // Closing the share sheet is not a failure.
      if (!(err instanceof DOMException && err.name === "AbortError")) setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="qr-share">
      <button type="button" className="btn secondary small" disabled={busy} onClick={run}>
        <Icon name="share" size={18} />
        {share ? "Chia sẻ mã QR" : "Tải ảnh mã QR"}
      </button>
      {failed ? (
        <p className="help error" role="alert">
          Không chia sẻ được ảnh. Hãy thử lại.
        </p>
      ) : null}
    </div>
  );
}
