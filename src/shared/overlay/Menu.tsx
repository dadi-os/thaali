import { useEffect, useRef, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { pushToast } from "../../contexts/toasts";
import { Icon } from "../ui/Icon";
import { Truncate } from "../ui/Truncate";
import { tidyActions, type Action, type ActionList } from "../interaction/actions";
import { useArm } from "../interaction/useArm";
import { ARM, MENU, SWAP } from "../motion";

/** Turn a key combination such as "mod+shift+k" into what a menu row shows: ⌘⇧K on a Mac. */
function shortcutLabel(shortcut: string): string {
  const mac = navigator.platform.startsWith("Mac");
  return shortcut
    .split("+")
    .map((part) => {
      switch (part) {
        case "mod":
          return mac ? "⌘" : "Ctrl";
        case "shift":
          return mac ? "⇧" : "Shift";
        case "alt":
          return mac ? "⌥" : "Alt";
        default:
          return part.length === 1 ? part.toUpperCase() : part;
      }
    })
    .join(mac ? "" : "+");
}

/** Run an action; a failure reaches the person as a toast instead of vanishing. */
function runAction(action: Action): void {
  void Promise.resolve()
    .then(action.run)
    .catch((err: unknown) => {
      pushToast({ key: `action:${action.id}`, tone: "error", title: `${action.label} failed`, body: err instanceof Error ? err.message : String(err) });
    });
}

/** Props of {@link MenuSurface}. */
export type MenuSurfaceProps = {
  /** The rows, in order. */
  actions: ActionList;
  /** Called after a row is chosen, so the host can close the menu. */
  onChosen: () => void;
  /** Where the surface grows from, as a CSS transform origin. */
  origin?: string;
  /** Width in px. */
  width?: number;
};

/**
 * The menu panel: rows with an icon, a label, a shortcut and a check, arrow keys to move, Enter to choose.
 * One panel for every menu in the app (context menus, `...` menus, dropdowns).
 */
export function MenuSurface({ actions, onChosen, origin = "top left", width = 220 }: MenuSurfaceProps) {
  const ref = useRef<HTMLDivElement>(null);
  const rows = tidyActions(actions);
  /** The row that asks before it runs and has been pressed once. */
  const { armed, arm, disarm } = useArm();

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, []);

  const move = (event: KeyboardEvent<HTMLDivElement>): void => {
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(at + 1) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(at - 1 + items.length) % items.length]?.focus();
    }
  };

  return (
    <motion.div
      ref={ref}
      role="menu"
      className="floating menu-panel"
      style={{ width, maxHeight: "calc(100vh - 24px)", overflowY: "auto", transformOrigin: origin, animation: "none" }}
      onKeyDown={move}
      onContextMenu={(event) => event.preventDefault()}
      {...MENU}
    >
      {rows.map((row, i) =>
        row === "separator" ? (
          <div key={`s${i}`} role="separator" style={{ height: 1, margin: "4px 8px", background: "var(--rule)" }} />
        ) : (
          <button
            key={row.id}
            type="button"
            role="menuitem"
            disabled={row.disabledReason !== undefined}
            title={row.disabledReason ?? (armed === row.id ? undefined : row.detail)}
            aria-describedby={armed === row.id ? `${row.id}-ask` : undefined}
            data-armed={armed === row.id ? "" : undefined}
            className={["menu-item", row.selected ? "hl-on" : "", "ui-trans", "ui-hover-fill"].join(" ")}
            style={{ position: "relative", ...(row.destructive ? { color: "var(--error)" } : null), ...(row.confirm !== undefined && row.detail !== undefined ? { transition: "height var(--fast) var(--ease), background-color var(--fast) var(--ease)", height: armed === row.id ? 54 : undefined } : null) }}
            onPointerEnter={() => armed !== null && armed !== row.id && disarm()}
            onFocus={() => armed !== null && armed !== row.id && disarm()}
            onClick={() => {
              if (row.confirm !== undefined && armed !== row.id) {
                arm(row.id);
                return;
              }
              if (row.keepOpen !== true) {
                onChosen();
              }
              runAction(row);
            }}
          >
            <AnimatePresence>{armed === row.id ? <motion.span key="arm" aria-hidden {...ARM} className="pointer-events-none absolute inset-0 origin-left rounded-[inherit] bg-[var(--error-fill)]" /> : null}</AnimatePresence>
            <span style={{ position: "relative", display: "flex", width: 15, color: row.destructive ? "var(--error)" : "var(--ink-muted)" }}>{row.icon ? <Icon name={row.icon} size={15} /> : null}</span>
            <span style={{ position: "relative", display: "grid", flex: 1, minWidth: 0 }}>
              <AnimatePresence initial={false} mode="popLayout">
                {armed === row.id ? (
                  <motion.span key="ask" id={`${row.id}-ask`} {...SWAP} style={{ gridArea: "1 / 1", display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
                    <Truncate text={row.confirm!} style={{ minWidth: 0, fontWeight: 600 }} />
                    {row.detail === undefined ? null : <Truncate text={row.detail} style={{ minWidth: 0, fontSize: 12, fontWeight: 400, color: "var(--ink-muted)" }} />}
                  </motion.span>
                ) : (
                  <motion.span key="say" {...SWAP} style={{ gridArea: "1 / 1", minWidth: 0 }}>
                    <Truncate text={row.label} style={{ minWidth: 0 }} />
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
            {row.shortcut ? <span style={{ fontSize: 12, color: "var(--ink-faint)" }}>{shortcutLabel(row.shortcut)}</span> : null}
            {row.count === undefined ? null : <span style={{ fontSize: 12.5, color: "var(--ink-muted)", fontVariantNumeric: "tabular-nums" }}>{row.count}</span>}
            {row.selected ? (
              <span style={{ display: "flex", color: "var(--sage-deep)" }}>
                <Icon name="check" size={15} />
              </span>
            ) : null}
          </button>
        ),
      )}
    </motion.div>
  );
}
