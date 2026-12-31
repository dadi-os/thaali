import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { TYPE_META } from "../../chaavi/draft";
import { usedLine } from "../../chaavi/usage";
import { useArm } from "../../../shared/interaction/useArm";
import { ARM, FAST_S, EASE, MENU, SWAP } from "../../../shared/motion";
import { Button } from "../../../shared/ui/Button";
import { Icon } from "../../../shared/ui/Icon";
import { Truncate } from "../../../shared/ui/Truncate";
import { useDarkGlyph } from "../sidebar/iconTone";
import { FILL_ROWS, fillRows, type FillEntry, type FillState } from "./fill";

const WIDTH = 320;
const ROW = 48;

/** A row's picture: a login's site icon where an open tab has one (as the sidebar draws it), else the glyph of the item's type. */
function EntryMark({ entry }: { entry: FillEntry }) {
  const [settled, setSettled] = useState<{ src: string; ok: boolean } | null>(null);
  const shown = entry.icon !== null && settled?.src === entry.icon && settled.ok;
  const failed = entry.icon !== null && settled?.src === entry.icon && !settled.ok;
  const dark = useDarkGlyph(entry.icon, shown);
  return (
    <span className="relative flex size-8 flex-none items-center justify-center rounded-[10px] bg-sage-fill text-sage-text">
      {shown ? null : <Icon name={TYPE_META[entry.type].icon} size={16} />}
      {entry.icon === null || failed ? null : (
        <span className="web-mark absolute" data-glyph={dark ? "dark" : undefined} style={{ width: 18, height: 18 }} aria-hidden>
          <img src={entry.icon} alt="" draggable={false} data-ready={shown ? "" : undefined} onLoad={() => setSettled({ src: entry.icon!, ok: true })} onError={() => setSettled({ src: entry.icon!, ok: false })} />
        </span>
      )}
    </span>
  );
}

/** Props of {@link FillList}. */
export type FillListProps = {
  /** What to show. */
  state: FillState;
  /** The site the page is on, named when nothing is saved for it and when a login saved for another site asks before it fills. */
  host: string;
  now: number;
  /** The item chosen, by id. The list goes at once; the fill is the caller's, and so is saying it failed. */
  onFill: (item: string) => void;
  /** Asks the owner to unlock Chaavi and reads the list again; shown when Chaavi is locked. */
  onUnlock: () => void;
};

/**
 * The one way Chaavi fills a page: a field that reads "Fill with…" over the few items that suit the page (this site's logins, and cards, identities or
 * papers when the page has fields for them), most recently used first. Typing searches the whole vault, every item type, in place. The keyboard stays in
 * the field: Up and Down move through every match (the list scrolls under them, and under the wheel), Enter fills, Escape or a press outside puts it away (the surface that holds it does that; there is no button for it).
 * A login saved for another site turns into a question on the first Enter and fills on the second. When each item was last used is its row's tooltip.
 */
export function FillList({ state, host, now, onFill, onUnlock }: FillListProps) {
  const surface = useRef<HTMLDivElement>(null);
  const list = useId();
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const { armed, arm, disarm } = useArm();
  const rows = state.kind === "list" ? fillRows(state.entries, state.page, query) : [];
  /** Set by an arrow key, so the row it lands on is brought into view; a pointer moving over the list never scrolls it. */
  const follow = useRef(false);
  const active = rows[Math.min(at, rows.length - 1)];

  useEffect(() => {
    surface.current?.querySelector<HTMLElement>(state.kind === "list" ? "input" : "button")?.focus({ preventScroll: true });
  }, [state.kind]);

  useEffect(() => {
    if (follow.current) {
      follow.current = false;
      surface.current?.querySelector("[role=option][aria-selected=true]")?.scrollIntoView({ block: "nearest" });
    }
  }, [at]);

  const choose = (entry: FillEntry) => {
    if (entry.elsewhere !== null && armed !== entry.id) {
      arm(entry.id);
      return;
    }
    onFill(entry.id);
  };
  const move = (to: number) => {
    disarm();
    setAt((to + rows.length) % Math.max(1, rows.length));
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      follow.current = true;
      move(Math.min(at, rows.length - 1) + (event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Enter" && active !== undefined) {
      event.preventDefault();
      choose(active);
    } else if (event.key === "Escape" && armed !== null) {
      // The question goes first; the next Escape puts the list away.
      event.preventDefault();
      disarm();
    }
  };

  const row = (entry: FillEntry, index: number) => {
    const asking = armed === entry.id;
    const on = entry === active;
    return (
      <motion.button
        key={entry.id}
        id={`${list}-${entry.id}`}
        type="button"
        role="option"
        aria-selected={on}
        tabIndex={-1}
        title={asking ? undefined : entry.lastUsed === null ? "Never used" : `Last used ${usedLine(entry.lastUsed, now)}`}
        onMouseDown={(event) => event.preventDefault()}
        onPointerMove={() => (on ? undefined : move(index))}
        onClick={() => choose(entry)}
        style={{ height: ROW }}
        className={["web-row ui-trans ui-hover-fill outline-none", on ? "hl-on" : ""].join(" ")}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0, transition: { duration: 0.08 } }}
        transition={{ duration: FAST_S, ease: EASE }}
      >
        <AnimatePresence>{asking ? <motion.span key="arm" aria-hidden {...ARM} className="pointer-events-none absolute inset-0 origin-left rounded-[inherit] bg-[var(--error-fill)]" /> : null}</AnimatePresence>
        <EntryMark entry={entry} />
        <span className="relative grid min-w-0 flex-1">
          <AnimatePresence initial={false} mode="popLayout">
            {asking ? (
              <motion.span key="ask" {...SWAP} className="flex min-w-0 flex-col gap-0.5" style={{ gridArea: "1 / 1" }}>
                <Truncate text={`Fill on ${host} anyway?`} className="text-[14px] font-semibold text-ink" />
                <Truncate text={entry.elsewhere === "" ? "It is saved for no site" : `It is saved for ${entry.elsewhere}`} className="text-[12px] text-ink-muted" />
              </motion.span>
            ) : (
              <motion.span key="say" {...SWAP} className="flex min-w-0 flex-col gap-0.5" style={{ gridArea: "1 / 1" }}>
                <Truncate text={entry.name} className="text-[14px] font-medium text-ink" />
                {entry.detail === "" && (entry.elsewhere ?? "") === "" ? null : <Truncate text={[entry.detail, entry.elsewhere ?? ""].filter((part) => part !== "").join(" · ")} className="text-[12px] text-ink-muted" />}
              </motion.span>
            )}
          </AnimatePresence>
        </span>
      </motion.button>
    );
  };

  const body = () => {
    switch (state.kind) {
      case "loading":
        return (
          <div className="flex flex-col gap-2 p-4" aria-busy="true" aria-label="Loading Chaavi">
            <span className="h-3 w-2/3 animate-pulse rounded bg-rule" />
            <span className="h-3 w-1/2 animate-pulse rounded bg-rule" />
          </div>
        );
      case "locked":
        return (
          <div className="flex flex-col items-start gap-3 p-4">
            <p className="text-[13px] text-ink-muted">Chaavi is locked</p>
            <Button tone="fill" size="md" onClick={onUnlock}>
              Unlock
            </Button>
          </div>
        );
      case "unreachable":
        return <p className="p-4 text-[13px] text-ink-muted">Chaavi is not answering</p>;
      case "insecure":
        return <p className="p-4 text-[13px] text-ink-muted">Chaavi fills only pages served over https</p>;
      case "list":
        return (
          <>
            <div className="p-1">
              <input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setAt(0);
                  disarm();
                }}
                onKeyDown={keys}
                role="combobox"
                aria-expanded={rows.length > 0}
                aria-controls={list}
                aria-activedescendant={active === undefined ? undefined : `${list}-${active.id}`}
                aria-label="Fill with"
                placeholder="Fill with…"
                spellCheck={false}
                autoComplete="off"
                className="cinp h-9 w-full rounded-[10px] bg-[var(--hl-hover)] px-3 text-[14px] text-ink"
              />
            </div>
            <div id={list} role="listbox" aria-label="Chaavi items" className="scroll flex flex-col overscroll-contain" style={{ maxHeight: FILL_ROWS * ROW, scrollPaddingBlock: ROW / 2 }}>
              <AnimatePresence initial={false}>{rows.map(row)}</AnimatePresence>
            </div>
            {rows.length > 0 ? null : <p className="px-3 py-3 text-[13px] text-ink-muted [overflow-wrap:anywhere]">{query.trim() !== "" ? "Nothing in Chaavi matches" : host === "" ? "Type to search Chaavi" : `Nothing saved for ${host}. Type to search Chaavi.`}</p>}
          </>
        );
    }
  };

  return (
    <div ref={surface} style={{ width: WIDTH }}>
      <motion.div className="floating menu-panel" style={{ width: WIDTH, padding: 4, transformOrigin: "top right", animation: "none" }} {...MENU}>
        {body()}
      </motion.div>
    </div>
  );
}
