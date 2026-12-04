import type { ReactNode } from "react";
import { Icon } from "../../shared/ui/Icon";
import { Truncate } from "../../shared/ui/Truncate";

export type CheckRowProps = {
  /** What the row stands for. */
  name: string;
  /** A quieter word at the row's end, such as what the device is doing. */
  note?: string;
  /** Drawn before the name, such as a light's dot. */
  mark?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
};

/** One row of a checklist: a full-width checkbox with its name, a quiet note and a tick while it is checked. */
export function CheckRow({ name, note, mark, checked, disabled = false, onChange }: CheckRowProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="ui-trans ui-hover-fill"
      style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minWidth: 0, height: 36, padding: "0 10px", borderRadius: 10, textAlign: "left", fontSize: 14, ...(disabled ? { opacity: 0.45 } : {}) }}
    >
      {mark}
      <Truncate text={name} style={{ flex: 1, minWidth: 0, fontWeight: checked ? 600 : 400 }} />
      {note === undefined ? null : <span style={{ flex: "none", fontSize: 13, color: "var(--ink-muted)" }}>{note}</span>}
      <span aria-hidden style={{ display: "flex", flex: "none", width: 16, color: "var(--sage-deep)", opacity: checked ? 1 : 0, transition: "opacity var(--fast) var(--ease)" }}>
        <Icon name="check" size={16} />
      </span>
    </button>
  );
}

export type TagChecklistProps = {
  /** Every tag there is to choose from, by name. */
  known: string[];
  /** The chosen tags, by name; one Ghar has not seen is a new tag. */
  chosen: string[];
  disabled?: boolean;
  onChange: (chosen: string[]) => void;
};

/** The tags a device carries, as a checklist of every tag and a field that starts a new one on Enter. */
export function TagChecklist({ known, chosen, disabled = false, onChange }: TagChecklistProps) {
  const names = [...new Set([...known, ...chosen])];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {names.length === 0 ? null : (
        <div role="group" aria-label="Tags" style={{ display: "flex", flexDirection: "column" }}>
          {names.map((name) => (
            <CheckRow key={name} name={name} checked={chosen.includes(name)} disabled={disabled} onChange={(checked) => onChange(checked ? [...chosen, name] : chosen.filter((tag) => tag !== name))} />
          ))}
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", height: 36, padding: "0 10px", borderRadius: 10, border: "1px dashed var(--sage-line)" }}>
        <input
          className="cinp"
          placeholder="New tag"
          aria-label="New tag"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          style={{ fontSize: 14, color: "var(--ink)" }}
          onKeyDown={(event) => {
            const name = event.currentTarget.value.trim();
            if (event.key === "Enter" && name.length > 0) {
              event.currentTarget.value = "";
              if (!chosen.includes(name)) {
                onChange([...chosen, name]);
              }
            }
          }}
        />
      </div>
    </div>
  );
}
