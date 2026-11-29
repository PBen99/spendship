import { useState, type FormEvent } from "react";
import { checkSheetName } from "@shared/expense";
import { CURRENCY_CODES, type Currency } from "@shared/money";
import type { Sheet } from "@shared/types";
import { api, failureText, fieldErrors, useApi, type FieldErrors } from "../api";
import { Alert, Icon, LoadError, NotFound, useSessionGuard } from "../components";
import { Link, navigate } from "../router";

export function SheetForm({ params }: { params: Record<string, string> }) {
  const id = params.id;
  const { data, error, reload } = useApi<{ sheet: Sheet }>(id ? `/api/sheets/${encodeURIComponent(id)}` : null);
  if (!id) return <FormBody />;
  if (error?.status === 404) return <NotFound />;
  if (error) return <LoadError error={error} reload={reload} />;
  if (!data) return <main className="screen center">Loading…</main>;
  return <FormBody sheet={data.sheet} />;
}

function FormBody({ sheet }: { sheet?: Sheet }) {
  const [name, setName] = useState(sheet?.name ?? "");
  const [currency, setCurrency] = useState<Currency>(sheet?.currency ?? "VND");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failed, setFailed] = useState<string | null>(null);
  const guard = useSessionGuard();
  const [busy, setBusy] = useState(false);
  const back = sheet ? `/sheets/${sheet.id}` : "/sheets";

  async function submit(e: FormEvent) {
    e.preventDefault();
    const nameError = checkSheetName(name);
    if (nameError) {
      setErrors({ name: nameError });
      return;
    }
    setBusy(true);
    setFailed(null);
    try {
      const body = { name: name.trim(), currency };
      if (sheet) {
        await api<{ sheet: Sheet }>(`/api/sheets/${encodeURIComponent(sheet.id)}`, { method: "PATCH", body });
        navigate(back, { replace: true });
      } else {
        const res = await api<{ sheet: Sheet }>("/api/sheets", { method: "POST", body });
        navigate(`/sheets/${res.sheet.id}`, { replace: true });
      }
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields) setErrors(fields);
      else if (!guard(err)) setFailed(failureText(err));
    } finally {
      setBusy(false);
    }
  }

  const nameError = errors.name ?? errors.form;
  return (
    <form className="screen" onSubmit={submit} noValidate style={{ gap: 16 }}>
      <div className="topbar">
        <Link className="icon-btn" href={back} aria-label="Back">
          <Icon name="back" />
        </Link>
        <h1 className="page-title">{sheet ? "Edit sheet" : "New sheet"}</h1>
      </div>
      {failed ? <Alert>{failed}</Alert> : null}
      <div className="field">
        <label htmlFor="sf-name">Sheet name</label>
        <div className={`control${nameError ? " invalid" : ""}`}>
          <input
            id="sf-name"
            value={name}
            autoComplete="off"
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? "sf-name-help" : undefined}
            onChange={(e) => {
              setName(e.target.value);
              if (errors.name) setErrors({ ...errors, name: undefined });
            }}
          />
        </div>
        {nameError ? (
          <p id="sf-name-help" className="help error">
            {nameError}
          </p>
        ) : null}
      </div>
      <div className="field">
        <span className="label" id="sf-currency">
          Currency
        </span>
        <div className="segmented" role="group" aria-labelledby="sf-currency">
          {CURRENCY_CODES.map((c) => (
            <button key={c} type="button" aria-pressed={c === currency} onClick={() => setCurrency(c)}>
              {c}
            </button>
          ))}
        </div>
      </div>
      <div className="push-bottom">
        <button className="btn primary" type="submit" disabled={busy}>
          {sheet ? "Save changes" : "Create sheet"}
        </button>
      </div>
    </form>
  );
}
