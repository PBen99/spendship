import { useRef, useState } from "react";
import { localToday, monthOf, savedTime, shortDate } from "@shared/dates";
import { formatAmount, formatMoney } from "@shared/money";
import { planSplit } from "@shared/splits";
import type { ExpenseDetail, Participant } from "@shared/types";
import { remembered } from "../api";
import { Icon } from "../components";
import { payerName } from "../participants";
import { Link, Redirect, navigate } from "../router";
import { isChange, resolveConflict, usePending, type Choice, type PendingChange } from "../sync";

// Spec 011: "Xử lý xung đột", where a change kept on the device meets a newer version on the server.

/** The user's part of their own version, worked out by the server's own rule (`planSplit`). */
function myShareOf(p: PendingChange): number | null {
  const { base, body } = p;
  if (body.amount === null) return null;
  const people = remembered<{ participants: Participant[] }>(`/api/sheets/${encodeURIComponent(p.sheetId)}/participants`)?.participants;
  const stored = base.split.shares;
  // Without the sheet's people on the device, the expense's own people stand in for them.
  const sorted = people ? [...people].sort((a, b) => a.position - b.position) : null;
  const plan = planSplit(
    {
      order: sorted ? sorted.map((x) => x.id) : stored.map((s) => s.participantId),
      active: new Set(sorted ? sorted.filter((x) => !x.removed).map((x) => x.id) : stored.map((s) => s.participantId)),
      current: { method: base.split.method, shares: stored.map(({ participantId, amount }) => ({ participantId, amount })) },
      ownerId: people?.find((x) => x.isOwner)?.id ?? stored.find((s) => s.isOwner)?.participantId ?? "",
      shared: true,
    },
    body.split ?? null,
    body.amount,
    base.amount,
  );
  if (!plan.ok) return null;
  const me = people?.find((x) => x.isMe)?.id ?? stored.find((s) => s.isMe)?.participantId;
  return plan.shares.find((s) => s.participantId === me)?.amount ?? 0;
}

function noteText(note: string | null) {
  return note ? `ghi chú: "${note}"` : "không có ghi chú";
}

type Version = { amount: number | null; item: string | null; spentOn: string; note: string | null; myShare: number | null };

function VersionCard(props: {
  title: string;
  when: string;
  version: Version;
  other: Version;
  shared: boolean;
  diff?: number;
  checked: boolean;
  disabled?: string;
  /** This version is Void: it counts nowhere, so no part and no difference are shown. */
  voided?: boolean;
  onPick: () => void;
}) {
  const { version: v, other } = props;
  const share = props.shared && !props.voided && v.myShare !== null ? `Phần của bạn ${formatMoney(v.myShare)}` : null;
  const lines = [share, noteText(v.note)].filter(Boolean);
  const showItem = v.item !== other.item || v.spentOn !== other.spentOn;
  return (
    <button type="button" role="radio" aria-checked={props.checked} className="conflict-card" disabled={props.disabled !== undefined} onClick={props.onPick}>
      <span className="conflict-dot" aria-hidden="true" />
      <span className="conflict-body">
        <span className="conflict-head">
          <b>{props.title}</b>
          <span>{props.when}</span>
        </span>
        <span className="conflict-amount">
          {v.amount === null ? "—" : formatMoney(v.amount)}
          {props.voided ? <span className="badge void">Đã hủy</span> : null}
          {props.diff && !props.voided ? (
            <span className="conflict-diff">
              {props.diff > 0 ? "+" : "−"}
              {formatAmount(Math.abs(props.diff))}
            </span>
          ) : null}
        </span>
        {showItem ? <span className="conflict-sub">{`${v.item ?? "Không tên"} · ${shortDate(v.spentOn, localToday())}`}</span> : null}
        <span className="conflict-sub">{props.disabled ?? lines.join(" · ")}</span>
      </span>
    </button>
  );
}

export function SyncConflict({ params }: { params: Record<string, string> }) {
  const id = params.id ?? "";
  const pending = usePending().find((p) => p.id === id);
  // Once chosen, the page is on its way out: it must not send the user elsewhere when the change goes.
  const chosen = useRef(false);
  if (!pending || !isChange(pending) || !pending.conflict) return chosen.current ? null : <Redirect to={`/expenses/${id}`} />;
  return (
    <ConflictBody
      change={pending}
      theirs={pending.conflict}
      onChosen={() => {
        chosen.current = true;
      }}
    />
  );
}

function ConflictBody({
  change,
  theirs,
  onChosen,
}: {
  change: PendingChange;
  theirs: ExpenseDetail;
  onChosen: () => void;
}) {
  const [pick, setPick] = useState<Choice>("theirs");
  // Whoever made the newest change; the user themself means another device.
  const last = theirs.history[0]?.by;
  const name = last && !last.isMe ? last.name : null;
  const item = change.body.item ?? theirs.item ?? "Không tên";
  const intro = name
    ? `Bạn và ${name} cùng sửa "${item}"${change.offline ? " khi bạn đang ngoại tuyến" : ""}.`
    : `Khoản chi "${item}" đã được sửa trên thiết bị khác.`;
  const shared = theirs.sheetMembers > 1 || theirs.split.shares.some((s) => !s.isMe);
  const payer = payerName(theirs.payer ?? undefined);
  const context = shared
    ? [theirs.sheetName, payer ? `${payer} trả` : null, `${theirs.shareCount} người`].filter(Boolean).join(" · ")
    : theirs.sheetName;
  const mine: Version = { ...change.body, myShare: shared ? myShareOf(change) : null };
  const other: Version = theirs;
  const theirsTitle = name ? `Bản của ${name}` : "Bản đã đồng bộ";
  const voided = theirs.status === "void";
  const choice: Choice = voided && pick === "mine" ? "theirs" : pick;
  const cta = { mine: "Giữ bản của bạn", theirs: name ? `Giữ bản của ${name}` : "Giữ bản đã đồng bộ", both: "Giữ cả hai" }[choice];
  const diff = mine.amount !== null && other.amount !== null ? other.amount - mine.amount : 0;

  function apply() {
    onChosen();
    navigate(
      choice === "both" ? `/sheets/${encodeURIComponent(change.sheetId)}?month=${monthOf(change.body.spentOn)}` : `/expenses/${change.id}`,
      { replace: true },
    );
    resolveConflict(change, choice);
  }

  return (
    <main className="screen" style={{ gap: 16 }}>
      <div className="topbar">
        <Link className="icon-btn" href={`/expenses/${change.id}`} aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Xử lý xung đột</h1>
      </div>
      <div className="banner draft" role="status">
        <Icon name="sync" />
        <span>{intro} Hãy chọn phiên bản cần giữ. Sẽ không mất gì cho đến khi bạn quyết định.</span>
      </div>
      <div className="conflict-context">{context}</div>
      <div role="radiogroup" aria-label="Phiên bản cần giữ" className="conflict-choices">
        <VersionCard
          title="Bản của bạn"
          when={`thiết bị này · ${savedTime(change.savedAt)}`}
          version={mine}
          other={other}
          shared={shared}
          checked={choice === "mine"}
          disabled={voided ? "Khoản chi đã bị hủy nên không giữ được bản của bạn." : undefined}
          onPick={() => setPick("mine")}
        />
        <VersionCard
          title={theirsTitle}
          when={`đã đồng bộ · ${savedTime(theirs.updatedAt)}`}
          version={other}
          other={mine}
          shared={shared}
          diff={diff}
          voided={voided}
          checked={choice === "theirs"}
          onPick={() => setPick("theirs")}
        />
        <button type="button" role="radio" aria-checked={choice === "both"} className="conflict-card" onClick={() => setPick("both")}>
          <span className="conflict-dot" aria-hidden="true" />
          <span className="conflict-body">
            <b>Giữ cả hai</b>
            <span className="conflict-sub">Lưu bản của bạn thành một nháp riêng để so sánh sau. Khoản nháp không được tính.</span>
          </span>
        </button>
      </div>
      {choice === "mine" && name ? <p className="help">{`${name} sẽ được thông báo về lựa chọn của bạn.`}</p> : null}
      <div className="push-bottom form-actions single">
        <button className="btn primary" type="button" onClick={apply}>
          {cta}
        </button>
      </div>
    </main>
  );
}
