import { useState, type KeyboardEvent } from "react";
import { checkParticipantName } from "@shared/participants";
import type { Participant } from "@shared/types";
import { Field, FieldError, initials } from "./components";
import { Link } from "./router";

const OWNER_COLOR = "#5b5bd6";
const COLORS = ["#0f7b6c", "#b2472f", "#8a3fa0"];

/** How a person reads as a subject: "Bạn" for the viewer, the name otherwise, "" when unknown. */
export function payerName(p: Pick<Participant, "isMe" | "name"> | undefined): string {
  if (!p) return "";
  return p.isMe ? "Bạn" : p.name;
}

/** Initials on a coloured disc; index 0 is the owner, the others cycle through the palette. */
export function Avatar({ name, index, size = 32 }: { name: string; index: number; size?: number }) {
  const background = index === 0 ? OWNER_COLOR : COLORS[(index - 1) % COLORS.length];
  return (
    <span
      className="p-avatar"
      aria-hidden="true"
      style={{ background, width: size, height: size, fontSize: size >= 40 ? ".85rem" : ".72rem" }}
    >
      {initials(name)}
    </span>
  );
}

/** Overlapping avatars (owner first) linking to `href`. */
export function AvatarStack({ names, href, label }: { names: readonly string[]; href: string; label: string }) {
  return (
    <Link className="avatar-stack" href={href} aria-label={label}>
      {names.map((n, i) => (
        <Avatar key={i} name={n} index={i} />
      ))}
    </Link>
  );
}

/**
 * Name field with a "Thêm" button, controlled by `value` / `onChange`. Enter or the button checks
 * the name against `taken` (active participants' names) and `count` (active participants incl. the
 * owner); a valid, trimmed name goes to `onAdd`, otherwise the message shows under the field. The
 * parent clears `value` once the name is really added. `error` is an outside message (e.g. from
 * the API or the form's submit), shown when there is no local one.
 */
export function NameAdder({
  id,
  label,
  placeholder,
  taken,
  count,
  value,
  error,
  onChange,
  onAdd,
}: {
  id: string;
  label: string;
  placeholder: string;
  taken: readonly string[];
  count: number;
  value: string;
  error?: string | null;
  onChange: (value: string) => void;
  onAdd: (name: string) => void;
}) {
  const [message, setMessage] = useState<string | null>(null);

  function add() {
    const problem = checkParticipantName(value, taken, count);
    if (problem) {
      setMessage(problem);
      return;
    }
    setMessage(null);
    onAdd(value.trim());
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      add();
    }
  }

  return (
    <Field
      id={id}
      label={label}
      icon="user"
      placeholder={placeholder}
      autoComplete="off"
      value={value}
      error={message ?? error}
      onChange={(e) => {
        onChange(e.target.value);
        if (message) setMessage(null);
      }}
      onKeyDown={onKeyDown}
      trailing={
        <button className="add-btn" type="button" onClick={add}>
          Thêm
        </button>
      }
    />
  );
}

/** "Người trả": one chip per person, in the order given. */
export function PayerChips({ id, people, value, error, onPick }: { id: string; people: Participant[]; value: string | null; error?: string; onPick: (id: string) => void }) {
  return (
    <div className="field">
      <span className="label" aria-hidden="true">
        Người trả
      </span>
      <div
        className={`payer-chips${error ? " invalid" : ""}`}
        role="group"
        aria-label="Người trả"
        aria-describedby={error ? `${id}-help` : undefined}
      >
        {people.map((p, i) => (
          <button key={p.id} type="button" className="chip payer-chip" aria-pressed={value === p.id} onClick={() => onPick(p.id)}>
            <Avatar name={p.name} index={i} size={28} />
            {payerName(p)}
          </button>
        ))}
      </div>
      {error ? <FieldError id={`${id}-help`}>{error}</FieldError> : null}
    </div>
  );
}
