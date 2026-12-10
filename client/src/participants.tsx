import type { Participant } from "@shared/types";
import { FieldError, initials } from "./components";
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
