import { useState, type FormEvent } from "react";
import type { PaymentInfo as Info } from "@shared/types";
import { BANKS, normalizeAccountName, validatePaymentInfo, vietqrPayload } from "@shared/vietqr";
import { api, failureText, fieldErrors, useApi, type FieldErrors } from "../api";
import { Alert, ConfirmDialog, Field, FieldError, Icon, LoadError, Loading, useSessionGuard } from "../components";
import { QrCode } from "../qr";
import { Link, navigate, useLocation } from "../router";

/** Only same-site paths, so `?back=` cannot send the user elsewhere. */
export function safeBack(back: string | null): string {
  return back && back.startsWith("/") && !back.startsWith("//") ? back : "/";
}

/** "Thông tin thanh toán": the user's bank account for VietQR (spec 007). */
export function PaymentInfo() {
  const res = useApi<{ paymentInfo: Info | null }>("/api/me/payment-info", { refreshOnReturn: false });
  if (res.error) return <LoadError error={res.error} reload={res.reload} />;
  if (!res.data) return <Loading full />;
  return <PaymentInfoForm initial={res.data.paymentInfo} />;
}

function PaymentInfoForm({ initial }: { initial: Info | null }) {
  const { search } = useLocation();
  const back = safeBack(search.get("back"));
  const guard = useSessionGuard();
  const [bankBin, setBankBin] = useState(initial?.bankBin ?? "");
  const [query, setQuery] = useState("");
  const [accountNumber, setAccountNumber] = useState(initial?.accountNumber ?? "");
  const [accountName, setAccountName] = useState(initial?.accountName ?? "");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const q = query.trim().toLowerCase();
  const banks = q ? BANKS.filter((b) => b.name.toLowerCase().includes(q) || b.bin.startsWith(q)) : BANKS;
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
      if (back !== "/") navigate(back);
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
      navigate(back, { replace: true });
    } catch (err) {
      setConfirm(false);
      if (!guard(err)) setFailed(failureText(err));
      setBusy(false);
    }
  }

  return (
    <main className="screen">
      <div className="topbar">
        <Link className="icon-btn" href={back} aria-label="Quay lại">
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
        <fieldset className="field bank-field" aria-describedby={errors.bankBin ? "pi-bank-error" : undefined}>
          <legend className="label-like">Ngân hàng</legend>
          <div className="search">
            <Icon name="search" />
            <input
              aria-label="Tìm ngân hàng"
              placeholder="Tìm ngân hàng"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="bank-list" role="radiogroup" aria-label="Ngân hàng">
            {banks.map((b) => (
              <label key={b.bin} className={`bank-option${b.bin === bankBin ? " picked" : ""}`}>
                <input
                  type="radio"
                  name="pi-bank"
                  value={b.bin}
                  checked={b.bin === bankBin}
                  onChange={() => {
                    setBankBin(b.bin);
                    if (errors.bankBin) setErrors({ ...errors, bankBin: undefined });
                  }}
                />
                {b.name}
              </label>
            ))}
          </div>
          {errors.bankBin ? <FieldError id="pi-bank-error">{errors.bankBin}</FieldError> : null}
        </fieldset>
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
