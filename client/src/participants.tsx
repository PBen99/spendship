import { useState, type KeyboardEvent } from "react";
import { checkParticipantName } from "@shared/participants";
import type { Participant } from "@shared/types";
import { Field, initials } from "./components";
import { Link } from "./router";

const OWNER_COLOR = "#5b5bd6";
const COLORS = ["#0f7b6c", "#b2472f", "#8a3fa0"];

/** How a payer reads in the UI: "Bạn" for the owner, the name otherwise, "" when unknown. */
export function payerName(p: Participant | undefined): string {
  if (!p) return "";
  return p.isOwner ? "Bạn" : p.name;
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
 * Name field with a "Thêm" button. Enter or the button checks the name against `taken`
 * (active participants' names) and `count` (active participants incl. the owner); a valid
 * name goes to `onAdd` and the field clears, otherwise the message shows under the field.
 * `error` is an outside message (e.g. from the API), shown when there is no local one.
 */
export function NameAdder({
  id,
  label,
  placeholder,
  taken,
  count,
  error,
  onAdd,
}: {
  id: string;
  label: string;
  placeholder: string;
  taken: readonly string[];
  count: number;
  error?: string | null;
  onAdd: (name: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  function add() {
    const problem = checkParticipantName(draft, taken, count);
    if (problem) {
      setMessage(problem);
      return;
    }
    setMessage(null);
    setDraft("");
    onAdd(draft.trim());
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
      value={draft}
      error={message ?? error}
      onChange={(e) => {
        setDraft(e.target.value);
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
