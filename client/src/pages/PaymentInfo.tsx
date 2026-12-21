import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { PaymentInfo as Info } from "@shared/types";
import { BANKS, normalizeAccountName, validatePaymentInfo, vietqrPayload } from "@shared/vietqr";
import { api, failureText, fieldErrors, useApi, type FieldErrors } from "../api";
import { Alert, ConfirmDialog, Field, FieldError, Icon, LoadError, Loading, useDismiss, useSessionGuard } from "../components";
import { QrCode, ShareQrButton } from "../qr";
import { Link, navigate, useLocation } from "../router";

/** The `?back=` path when it stays on this site, otherwise null. */
export function safeBack(back: string | null): string | null {
  return back && back.startsWith("/") && !back.startsWith("//") ? back : null;
}

/** "Thông tin thanh toán": the user's bank account for VietQR (spec 007). */
export function PaymentInfo() {
  const res = useApi<{ paymentInfo: Info | null }>("/api/me/payment-info", { fresh: true });
  if (res.error) return <LoadError error={res.error} reload={res.reload} />;
  if (!res.data) return <Loading full />;
  return <PaymentInfoForm initial={res.data.paymentInfo} />;
}

function PaymentInfoForm({ initial }: { initial: Info | null }) {
  const { search } = useLocation();
  const back = safeBack(search.get("back"));
  const guard = useSessionGuard();
  const [bankBin, setBankBin] = useState(initial?.bankBin ?? "");
  const [accountNumber, setAccountNumber] = useState(initial?.accountNumber ?? "");
  const [accountName, setAccountName] = useState(initial?.accountName ?? "");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const preview = validatePaymentInfo({ bankBin, accountNumber, accountName: accountName || "X" });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailed(null);
    setSaved(false);
    const check = validatePaymentInfo({ bankBin, accountNumber, accountName });
    if (!check.ok) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const r = await api<{ paymentInfo: Info }>("/api/me/payment-info", { method: "PUT", body: check.value });
      setAccountNumber(r.paymentInfo.accountNumber);
      setAccountName(r.paymentInfo.accountName);
      setSaved(true);
      if (back) navigate(back);
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(fields);
      else if (!guard(err)) setFailed(failureText(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setFailed(null);
    try {
      await api("/api/me/payment-info", { method: "DELETE" });
      navigate(back ?? "/", { replace: true });
    } catch (err) {
      setConfirm(false);
      if (!guard(err)) setFailed(failureText(err));
      setBusy(false);
    }
  }

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href={back ?? "/"} aria-label="Quay lại">
          <Icon name="chevronLeft" />
        </Link>
        <h1 className="page-title">Thông tin thanh toán</h1>
      </div>
      {failed ? <Alert>{failed}</Alert> : null}
      {saved ? (
        <p className="help ok" role="status">
          Đã lưu thông tin thanh toán.
        </p>
      ) : null}
      <form className="form" onSubmit={submit} noValidate>
        <BankSelect
          value={bankBin}
          error={errors.bankBin}
          onPick={(bin) => {
            setBankBin(bin);
            if (errors.bankBin) setErrors({ ...errors, bankBin: undefined });
          }}
        />
        <Field
          id="pi-account"
          label="Số tài khoản"
          inputMode="numeric"
          autoComplete="off"
          value={accountNumber}
          error={errors.accountNumber}
          onChange={(e) => setAccountNumber(e.target.value)}
        />
        <Field
          id="pi-name"
          label="Tên chủ tài khoản"
          placeholder="NGUYEN VAN A"
          autoComplete="off"
          autoCapitalize="characters"
          value={accountName}
          error={errors.accountName}
          onChange={(e) => setAccountName(e.target.value)}
          onBlur={() => setAccountName(normalizeAccountName(accountName))}
        />
        {preview.ok ? (
          <div className="qr-preview">
            <span className="label-like">Mã QR của bạn</span>
            <QrCode
              payload={vietqrPayload({ bin: preview.value.bankBin, accountNumber: preview.value.accountNumber })}
              label="Mã QR thanh toán"
              size={168}
            />
            <ShareQrButton
              payload={vietqrPayload({ bin: preview.value.bankBin, accountNumber: preview.value.accountNumber })}
              caption={[
                BANKS.find((b) => b.bin === preview.value.bankBin)?.name ?? "",
                preview.value.accountNumber,
                accountName.trim() ? preview.value.accountName : "",
              ]}
            />
          </div>
        ) : null}
        <div className="push-bottom">
          <button className="btn primary" type="submit" disabled={busy}>
            Lưu
          </button>
          {initial ? (
            <button className="btn secondary danger" type="button" disabled={busy} onClick={() => setConfirm(true)}>
              Xóa thông tin thanh toán
            </button>
          ) : null}
        </div>
      </form>
      {confirm ? (
        <ConfirmDialog
          title="Xóa thông tin thanh toán?"
          text="Mã QR sẽ không còn hiện trong Thanh toán và bản tóm tắt."
          confirmLabel="Xóa"
          cancelLabel="Giữ lại"
          busy={busy}
          onConfirm={remove}
          onCancel={() => setConfirm(false)}
        />
      ) : null}
    </main>
  );
}

/**
 * "Ngân hàng" (spec 018): a closed field showing the picked bank. It opens a panel with a search box
 * and the filtered list; picking a bank fills the field and closes the panel.
 */
function BankSelect({ value, error, onPick }: { value: string; error?: string; onPick: (bin: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const picked = BANKS.find((b) => b.bin === value);

  const q = query.trim().toLowerCase();
  const banks = q ? BANKS.filter((b) => b.name.toLowerCase().includes(q) || b.bin.startsWith(q)) : BANKS;

  // The search is cleared when the panel opens, so the list does not change while it fades out.
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  const panel = useDismiss(open, close);

  function openPanel() {
    setQuery("");
    setActive(Math.max(0, BANKS.findIndex((b) => b.bin === value)));
    setOpen(true);
  }

  // The panel stays in the page (inert while closed) so it can animate both ways.
  useEffect(() => {
    if (open) search.current?.focus();
  }, [open]);

  function pick(bin: string) {
    onPick(bin);
    close();
  }

  // Keeps the highlighted bank in view while moving with the arrow keys.
  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!banks.length) return;
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + banks.length) % banks.length);
    } else if (e.key === "Enter") {
      e.preventDefault(); // never submits the form
      const bank = banks[active];
      if (bank) pick(bank.bin);
    }
  }

  return (
    <div className="field bank-field" ref={panel}>
      <span className="label-like" id="pi-bank-label">
        Ngân hàng
      </span>
      <button
        ref={trigger}
        type="button"
        className={`select-control${error ? " invalid" : ""}${picked ? "" : " no-value"}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls="pi-bank-panel"
        aria-labelledby="pi-bank-label pi-bank-value"
        aria-describedby={error ? "pi-bank-error" : undefined}
        aria-invalid={error ? true : undefined}
        onClick={() => (open ? close() : openPanel())}
      >
        <span id="pi-bank-value">{picked?.name ?? "Chọn ngân hàng"}</span>
        <span className={open ? "chevron open" : "chevron"}>
          <Icon name="chevronDown" size={18} />
        </span>
      </button>
      <div className={open ? "select-panel open" : "select-panel"} id="pi-bank-panel" inert={!open}>
          <div className="search">
            <Icon name="search" />
            <input
              ref={search}
              role="combobox"
              aria-label="Tìm ngân hàng"
              aria-expanded={open}
              aria-controls="pi-bank-list"
              aria-autocomplete="list"
              aria-activedescendant={banks[active] ? `pi-bank-${banks[active].bin}` : undefined}
              placeholder="Tìm ngân hàng"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKey}
            />
          </div>
          {banks.length ? (
            <ul className="bank-list" id="pi-bank-list" role="listbox" aria-label="Ngân hàng" ref={list}>
              {banks.map((b, i) => (
                <li
                  key={b.bin}
                  id={`pi-bank-${b.bin}`}
                  role="option"
                  aria-selected={b.bin === value}
                  className={`bank-option${b.bin === value ? " picked" : ""}${i === active ? " active" : ""}`}
                  // Keeps focus in the search box until the pick closes the panel.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(b.bin)}
                >
                  {b.name}
                  {b.bin === value ? <Icon name="check" size={18} /> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="help">Không tìm thấy ngân hàng.</p>
          )}
      </div>
      {error ? <FieldError id="pi-bank-error">{error}</FieldError> : null}
    </div>
  );
}
