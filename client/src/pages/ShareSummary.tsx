import { useEffect, useState } from "react";
import type { Transfer } from "@shared/balances";
import { formatMoney } from "@shared/money";
import { EXPIRY_CHOICES, EXPIRY_LABELS, type Expiry } from "@shared/share-links";
import type { Balances, PaymentInfo, ShareLink, Sheet } from "@shared/types";
import { maskAccount, vietqrPayload } from "@shared/vietqr";
import { FAILED, api, failureText, useApi } from "../api";
import { useAuth } from "../auth";
import { useSettleView, type People } from "../balances";
import { Alert, ConfirmDialog, Icon, LoadError, Loading, NotFound } from "../components";
import { QrCode, qrPng } from "../qr";
import { Link, navigate } from "../router";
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
  linkUrl: string | null = null,
): string {
  const name = (pid: string) => {
    const p = people.get(pid)?.participant;
    return p?.isOwner ? ownerName : (p?.name ?? "");
  };
  const lines = [`${sheetName} · tổng ${formatMoney(total)}`];
  if (transfers.length === 0) lines.push("• Đã thanh toán xong");
  for (const t of transfers) lines.push(`• ${name(t.from)} trả ${name(t.to)} ${formatMoney(t.amount)}`);
  if (info) lines.push(`Chuyển khoản: ${info.bankName} · ${info.accountNumber} · ${info.accountName}`);
  if (linkUrl) lines.push(`Xem mọi khoản chi: ${linkUrl}`);
  return lines.join("\n");
}

/** "Chia sẻ tóm tắt": a message for people without an account, optionally with the VietQR code. */
export function ShareSummary({ params }: { params: Params }) {
  const id = params.id!;
  const { user } = useAuth();
  const { data, error, notFound, reload } = useSettleData(id);
  const linkRes = useApi<{ link: ShareLink | null }>(`/api/sheets/${encodeURIComponent(id)}/link`);
  if (notFound) return <NotFound />;
  const failure = error ?? linkRes.error;
  if (failure) return <LoadError error={failure} reload={reload} />;
  if (!data || !linkRes.data || !user) return <Loading full />;
  return (
    <ShareBody
      id={id}
      sheet={data.sheet}
      balances={data.balances}
      info={data.info}
      ownerName={user.displayName}
      initialLink={linkRes.data.link}
    />
  );
}

function ShareBody({
  id,
  sheet,
  balances,
  info,
  ownerName,
  initialLink,
}: {
  id: string;
  sheet: Sheet;
  balances: Balances;
  info: PaymentInfo | null;
  ownerName: string;
  initialLink: ShareLink | null;
}) {
  const { people, transfers } = useSettleView(balances);
  const [link, setLink] = useState(initialLink);
  // The QR switch also decides whether the guest page shows the bank details (spec 008).
  const [withQr, setWithQr] = useState(initialLink?.showPayment ?? true);
  const [withLink, setWithLink] = useState(initialLink !== null);
  const [revoking, setRevoking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const linkPath = `/api/sheets/${encodeURIComponent(id)}/link`;
  const linkUrl = link && withLink ? `${location.origin}/view/${link.token}` : null;
  const qrOn = withQr && info !== null;
  const text = summaryText(sheet.name, balances.total, transfers, people, ownerName, qrOn ? info : null, linkUrl);

  useEffect(() => setCopied(false), [text]);

  async function change(run: () => Promise<{ link: ShareLink | null } | null>) {
    setFailed(null);
    setBusy(true);
    try {
      const res = await run();
      if (res) setLink(res.link);
    } catch (err) {
      setFailed(failureText(err));
    } finally {
      setBusy(false);
    }
  }

  function toggleQr(on: boolean) {
    setWithQr(on);
    if (link) void change(() => api(linkPath, { method: "PATCH", body: { showPayment: on } }));
  }

  function toggleLink(on: boolean) {
    setWithLink(on);
    if (on && !link) void change(() => api(linkPath, { method: "POST", body: { showPayment: withQr } }));
  }

  function revoke() {
    setRevoking(false);
    void change(async () => {
      await api(linkPath, { method: "DELETE" });
      setWithLink(false);
      return { link: null };
    });
  }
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
            onChange={(e) => toggleQr(e.target.checked)}
          />
        </label>
      ) : null}
      <label className="switch-row">
        <span>
          <span className="member-name">Kèm liên kết chỉ xem</span>
          <span className="member-sub">Mở được mà không cần tài khoản</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label="Kèm liên kết chỉ xem"
          checked={withLink && link !== null}
          disabled={busy}
          onChange={(e) => toggleLink(e.target.checked)}
        />
      </label>
      {link ? (
        <LinkControls
          link={link}
          settled={sheet.settled}
          busy={busy}
          onExpiry={(expiry) => void change(() => api(linkPath, { method: "PATCH", body: { expiry } }))}
          onRevoke={() => setRevoking(true)}
        />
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
      {revoking ? (
        <ConfirmDialog
          title="Thu hồi liên kết?"
          text="Ai có liên kết sẽ không mở được sổ nữa."
          confirmLabel="Thu hồi"
          cancelLabel="Giữ lại"
          onConfirm={revoke}
          onCancel={() => setRevoking(false)}
        />
      ) : null}
    </main>
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The choice that matches a link: "settled", or the shorter time that still covers its expiry. */
function expiryOf(link: ShareLink): Expiry {
  if (link.expiresSettled || link.expiresAt === null) return "settled";
  return link.expiresAt - Date.now() <= 7 * DAY_MS ? "7d" : "30d";
}

function expiryText(link: ShareLink): string {
  if (link.expiresAt === null) return "Hết hạn khi sổ đã thanh toán xong";
  const d = new Date(link.expiresAt);
  return `Hết hạn ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

/** Expiry, preview and revoke for the sheet's active link (spec 008). */
function LinkControls({
  link,
  settled,
  busy,
  onExpiry,
  onRevoke,
}: {
  link: ShareLink;
  settled: boolean;
  busy: boolean;
  onExpiry: (expiry: Expiry) => void;
  onRevoke: () => void;
}) {
  const choices = EXPIRY_CHOICES.filter((c) => c !== "settled" || !settled || link.expiresSettled);
  return (
    <section className="link-controls" aria-label="Liên kết chỉ xem">
      <div className="field">
        <label htmlFor="link-expiry">Liên kết hết hạn</label>
        <select id="link-expiry" value={expiryOf(link)} disabled={busy} onChange={(e) => onExpiry(e.target.value as Expiry)}>
          {choices.map((c) => (
            <option key={c} value={c}>
              {EXPIRY_LABELS[c]}
            </option>
          ))}
        </select>
        <span className="member-sub">{expiryText(link)}</span>
      </div>
      <div className="link-actions">
        <button type="button" className="btn secondary" onClick={() => navigate(`/view/${link.token}`)}>
          Xem trước những gì họ thấy
        </button>
        <button type="button" className="btn secondary danger" disabled={busy} onClick={onRevoke}>
          Thu hồi liên kết
        </button>
      </div>
    </section>
  );
}
