import { MENU_ITEMS } from "../../desktop/menu";
import { Sheet } from "../../overlay/Sheet";

const MAC = typeof navigator !== "undefined" && navigator.platform.startsWith("Mac");

/** An accelerator as the person reads it: `CmdOrCtrl+Shift+T` is ⇧⌘T on a Mac and Ctrl+Shift+T elsewhere. */
export function chordLabel(accel: string): string {
  const parts = accel.split("+");
  if (!MAC) {
    return parts.map((part) => (part === "CmdOrCtrl" ? "Ctrl" : part)).join("+");
  }
  const glyph: Record<string, string> = { CmdOrCtrl: "⌘", Cmd: "⌘", Ctrl: "⌃", Shift: "⇧", Alt: "⌥" };
  return parts.map((part) => glyph[part] ?? part).join("");
}

/** Every shortcut of the menu bar, from the same table the menu is built from, in a sheet under the title bar; Escape or a press outside puts it away. */
export function Shortcuts({ onClose }: { onClose: () => void }) {
  const rows = MENU_ITEMS.flatMap((def) => (def.id !== undefined && "text" in def && typeof def.accel === "string" ? [{ id: def.id, text: (def as { text: string }).text, accel: def.accel }] : []));
  return (
    <Sheet onClose={onClose} title="Keyboard shortcuts" width={400} outside>
      <div className="scroll flex flex-col gap-1 text-[13px]" style={{ maxHeight: "min(64vh, 30rem)" }}>
        {rows.map((row) => (
          <div key={row.id} className="flex justify-between gap-6 py-0.5">
            <span className="text-ink">{row.text}</span>
            <span className="text-ink-muted">{chordLabel(row.accel)}</span>
          </div>
        ))}
      </div>
    </Sheet>
  );
}
