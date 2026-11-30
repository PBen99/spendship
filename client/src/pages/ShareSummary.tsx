import { useState } from "react";
import type { Transfer } from "@shared/balances";
import { formatMoney } from "@shared/money";
import type { Balances, PaymentInfo, Sheet } from "@shared/types";
import { maskAccount, vietqrPayload } from "@shared/vietqr";
import { FAILED } from "../api";
import { useAuth } from "../auth";
import { useSettleView, type People } from "../balances";
import { Alert, Icon, LoadError, Loading, NotFound } from "../components";
import { QrCode, qrPng } from "../qr";
import { Link } from "../router";
import { useSettleData } from "./SettleUp";

type Params = Record<string, string>;

/** The text pasted into a chat: total, one line per transfer, and the bank line when asked for. */
export function summaryText(
  sheetName: string,
  total: number,
  transfers: readonly Transfer[],
  people: People,
  ownerName: string,
  info: PaymentInfo | null,
): string {
  const name = (pid: string) => {
    const p = people.get(pid)?.participant;
    return p?.isOwner ? ownerName : (p?.name ?? "");
  };
  const lines = [`${sheetName} · tổng ${formatMoney(total)}`];
  if (transfers.length === 0) lines.push("• Đã thanh toán xong");
  for (const t of transfers) lines.push(`• ${name(t.from)} trả ${name(t.to)} ${formatMoney(t.amount)}`);
  if (info) lines.push(`Chuyển khoản: ${info.bankName} · ${info.accountNumber} · ${info.accountName}`);
  return lines.join("\n");
}

/** "Chia sẻ tóm tắt": a message for people without an account, optionally with the VietQR code. */
export function ShareSummary({ params }: { params: Params }) {
  const id = params.id!;
  const { user } = useAuth();
  const { data, error, notFound, reload } = useSettleData(id);
  if (notFound) return <NotFound />;
  if (error) return <LoadError error={error} reload={reload} />;
  if (!data || !user) return <Loading full />;
  return <ShareBody id={id} sheet={data.sheet} balances={data.balances} info={data.info} ownerName={user.displayName} />;
}

function ShareBody({
  id,
  sheet,
  balances,
  info,
  ownerName,
}: {
  id: string;
  sheet: Sheet;
  balances: Balances;
  info: PaymentInfo | null;
  ownerName: string;
}) {
  const { people, transfers } = useSettleView(balances);
  const [withQr, setWithQr] = useState(true);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const qrOn = withQr && info !== null;
  const text = summaryText(sheet.name, balances.total, transfers, people, ownerName, qrOn ? info : null);
  const payload = info ? vietqrPayload({ bin: info.bankBin, accountNumber: info.accountNumber }) : null;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  async function copy() {
    setFailed(null);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setFailed(FAILED);
    }
  }

  async function share() {
    setFailed(null);
    try {
      const files = qrOn && payload ? [await qrPng(payload)] : [];
      const withFiles = files.length > 0 && navigator.canShare?.({ files }) === true;
      await navigator.share(withFiles ? { text, files } : { text });
    } catch (err) {
      // Closing the share sheet is not a failure.
      if (!(err instanceof DOMException && err.name === "AbortError")) setFailed(FAILED);
    }
  }

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href={`/sheets/${encodeURIComponent(id)}/settle`} aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Chia sẻ tóm tắt</h1>
      </div>
      <p className="page-sub">Dành cho người chưa có tài khoản. Dán vào bất kỳ cuộc trò chuyện nào.</p>
      {failed ? <Alert>{failed}</Alert> : null}
      {info ? (
        <label className="switch-row">
          <span>
            <span className="member-name">Kèm mã QR thanh toán</span>
            <span className="member-sub">
              {info.bankName} {maskAccount(info.accountNumber)}
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            aria-label="Kèm mã QR thanh toán"
            checked={withQr}
            onChange={(e) => {
              setWithQr(e.target.checked);
              setCopied(false);
            }}
          />
        </label>
      ) : null}
      <section className="summary-preview" aria-label="Xem trước tin nhắn">
        <pre>{text}</pre>
        {qrOn && payload ? <QrCode payload={payload} label="Mã QR thanh toán" size={160} /> : null}
      </section>
      <div className="push-bottom">
        <button className="btn primary" type="button" onClick={copy}>
          {copied ? "Đã sao chép ✓" : "Sao chép nội dung"}
        </button>
        {canShare ? (
          <button className="btn secondary" type="button" onClick={share}>
            Chia sẻ…
          </button>
        ) : null}
      </div>
    </main>
  );
}
