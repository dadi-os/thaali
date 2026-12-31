import { useEffect, useRef, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { pushToast } from "../../contexts/toasts";
import { Icon } from "../ui/Icon";
import { splitStrip, tidyActions, type Action, type ActionList } from "../interaction/actions";
import { shortcutLabel } from "../interaction/shortcuts";
import { useArm } from "../interaction/useArm";
import { ARM, MENU, SWAP } from "../motion";

/** Run an action; a failure reaches the person as a toast instead of vanishing. */
function runAction(action: Action): void {
  void Promise.resolve()
    .then(action.run)
    .catch((err: unknown) => {
      pushToast({ key: `action:${action.id}`, tone: "error", title: `${action.label} failed`, body: err instanceof Error ? err.message : String(err) });
    });
}

/** The heights the panel is made of, in px, for a host that places it before it has been measured. */
const STRIP_PX = 43;
const ROW_PX = 29;
const SEPARATOR_PX = 11;
const PAD_PX = 5;

/** How tall the panel is for these actions, borders included. */
export function menuHeight(actions: ActionList): number {
  const { strip, rows } = splitStrip(tidyActions(actions));
  const body = rows.reduce((sum, row) => sum + (row === "separator" ? SEPARATOR_PX : ROW_PX), 0);
  if (rows.length === 0) {
    return 2 + STRIP_PX - PAD_PX;
  }
  return 2 + (strip.length > 0 ? STRIP_PX : PAD_PX) + body + PAD_PX;
}

/** What a glyph's tooltip says: its name and its shortcut, and why it cannot run now. */
function glyphTip(action: Action): string {
  const named = action.shortcut === undefined ? action.label : `${action.label} (${shortcutLabel(action.shortcut)})`;
  return action.disabledReason === undefined ? named : `${named} · ${action.disabledReason}`;
}

/** What a row's tooltip says, if anything: why it cannot run or what it does (for a row that asks first, what is lost), and its shortcut. The row itself is words only. */
function rowTip(action: Action): string | undefined {
  const said = action.disabledReason ?? action.detail;
  const keys = action.shortcut === undefined ? undefined : shortcutLabel(action.shortcut);
  return said === undefined ? keys : keys === undefined ? said : `${said} (${keys})`;
}

const LEAF = (
  <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M21 3C10 4 4 10.5 4 20c9.5 0 16-5.5 17-17z" fill="currentColor" />
  </svg>
);

/** Props of {@link MenuSurface}. */
export type MenuSurfaceProps = {
  /** The actions, in order. */
  actions: ActionList;
  /** Called after an action is chosen, so the host can close the menu. */
  onChosen: () => void;
  /** Where the surface grows from, as a CSS transform origin. */
  origin?: string;
  /** Width in px. */
  width?: number;
};

/**
 * The menu panel, one for every menu in the app (context menus, `...` menus, dropdowns). The actions a menu marks `quick` are a strip of glyphs along its top
 * (`splitStrip`); the rest are rows of words. Nothing fills under the pointer: a glyph takes a soft square, a row inks in and a leaf marks it. Shortcuts are
 * not printed; a glyph's tooltip names it with its shortcut, and a row's says its shortcut, what it does, or why it cannot run. A row that asks before it
 * runs turns into its question in place, at the same height. Left and right move along the strip, up and down through the rows and between them and the
 * strip, Enter chooses.
 */
export function MenuSurface({ actions, onChosen, origin = "top left", width = 220 }: MenuSurfaceProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { strip, rows } = splitStrip(tidyActions(actions));
  /** The row that asks before it runs and has been pressed once. */
  const { armed, arm, disarm } = useArm();
  /** The glyph the keyboard was last on, which is where it comes back to the strip. */
  const lastGlyph = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, []);

  const move = (event: KeyboardEvent<HTMLDivElement>): void => {
    const enabled = (selector: string) => [...(ref.current?.querySelectorAll<HTMLButtonElement>(`${selector}:not(:disabled)`) ?? [])];
    const glyphs = enabled(".menu-glyph");
    const words = enabled(".menu-item");
    const active = document.activeElement as HTMLButtonElement;
    const inStrip = glyphs.indexOf(active);
    const inRows = words.indexOf(active);
    const stripStop = () => (lastGlyph.current !== null && glyphs.includes(lastGlyph.current) ? lastGlyph.current : glyphs[0]);
    let next: HTMLButtonElement | undefined;
    if (event.key === "ArrowDown") {
      next = inStrip >= 0 ? (words[0] ?? active) : (words[inRows + 1] ?? stripStop() ?? words[0]);
    } else if (event.key === "ArrowUp") {
      next = inStrip >= 0 ? (words[words.length - 1] ?? active) : inRows > 0 ? words[inRows - 1] : (stripStop() ?? words[words.length - 1]);
    } else if (event.key === "ArrowRight" && inStrip >= 0) {
      next = glyphs[(inStrip + 1) % glyphs.length];
    } else if (event.key === "ArrowLeft" && inStrip >= 0) {
      next = glyphs[(inStrip - 1 + glyphs.length) % glyphs.length];
    } else if (event.key === "Home") {
      next = glyphs[0] ?? words[0];
    } else if (event.key === "End") {
      next = words[words.length - 1] ?? glyphs[glyphs.length - 1];
    } else {
      return;
    }
    event.preventDefault();
    next?.focus();
    if (next !== undefined && glyphs.includes(next)) {
      lastGlyph.current = next;
    }
  };

  const choose = (action: Action): void => {
    if (action.confirm !== undefined && armed !== action.id) {
      arm(action.id);
      return;
    }
    if (action.keepOpen !== true) {
      onChosen();
    }
    runAction(action);
  };
  const letGo = (id: string) => (armed !== null && armed !== id ? disarm() : undefined);

  return (
    <motion.div ref={ref} role="menu" className="floating menu-panel" style={{ width, maxHeight: "calc(100vh - 24px)", overflowY: "auto", transformOrigin: origin, animation: "none" }} onKeyDown={move} onContextMenu={(event) => event.preventDefault()} {...MENU}>
      {strip.length === 0 ? null : (
        <div className="menu-strip">
          {strip.map((action, index) => (
            <button
              key={action.id}
              type="button"
              role="menuitem"
              className="menu-glyph"
              style={{ "--i": index } as React.CSSProperties}
              disabled={action.disabledReason !== undefined}
              title={glyphTip(action)}
              data-tip-side="top"
              onPointerEnter={() => letGo(action.id)}
              onFocus={() => letGo(action.id)}
              onClick={() => choose(action)}
            >
              <Icon name={action.icon} size={15} />
              <span className="sr-only">{action.label}</span>
            </button>
          ))}
        </div>
      )}
      {rows.map((row, i) =>
        row === "separator" ? (
          <div key={`s${i}`} role="separator" className="menu-sep" />
        ) : (
          <button
            key={row.id}
            type="button"
            role="menuitem"
            disabled={row.disabledReason !== undefined}
            title={rowTip(row)}
            data-tip-side="beside"
            aria-describedby={armed === row.id ? `${row.id}-ask` : undefined}
            data-armed={armed === row.id ? "" : undefined}
            data-danger={row.destructive ? "" : undefined}
            data-on={row.selected ? "" : undefined}
            className="menu-item"
            onPointerEnter={() => letGo(row.id)}
            onFocus={() => letGo(row.id)}
            onClick={() => choose(row)}
          >
            <AnimatePresence>{armed === row.id ? <motion.span key="arm" aria-hidden {...ARM} className="menu-arm" /> : null}</AnimatePresence>
            <span className="menu-leaf">{LEAF}</span>
            <span className="menu-label">
              <AnimatePresence initial={false} mode="popLayout">
                {armed === row.id ? (
                  <motion.span key="ask" id={`${row.id}-ask`} {...SWAP} className="menu-text" style={{ gridArea: "1 / 1" }}>
                    {row.confirm}
                  </motion.span>
                ) : (
                  <motion.span key="say" {...SWAP} className="menu-text" style={{ gridArea: "1 / 1" }}>
                    {row.label}
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
            {row.count === undefined ? null : <span className="menu-count">{row.count}</span>}
            {row.selected ? (
              <span className="menu-tick">
                <Icon name="check" size={13} />
              </span>
            ) : null}
          </button>
        ),
      )}
    </motion.div>
  );
}
