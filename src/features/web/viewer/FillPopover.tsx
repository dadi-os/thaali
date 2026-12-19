import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { usedLine } from "../../chaavi/usage";
import { useDismiss } from "../../../shared/interaction/dismiss";
import { MENU } from "../../../shared/motion";
import { Button } from "../../../shared/ui/Button";
import { Icon, type IconName } from "../../../shared/ui/Icon";
import { Truncate } from "../../../shared/ui/Truncate";
import type { NasWebFillItem, NasWebFillOffer } from "../../../types/nas";
import { groupByMatch } from "./fill";

/** What the popover can show besides an offer. */
export type FillState =
  | { kind: "offer"; offer: NasWebFillOffer }
  | { kind: "loading" }
  /** Chaavi is locked: the person confirms they own this computer, then the list is read again. */
  | { kind: "locked" }
  | { kind: "unconfigured" }
  | { kind: "unreachable" }
  | { kind: "frozen" };

const WIDTH = 360;
const GAP = 6;
const EDGE = 8;
const ICONS: Record<NasWebFillItem["type"], IconName> = { login: "key", card: "card", totp: "clock" };

/** What one row says under the item's name: the username, or the card's brand and last four, and quietly after it when it was last used. */
function detailOf(item: NasWebFillItem, now: number): { who: string; used: string } {
  return { who: item.hint ?? item.username ?? "", used: item.last_used === undefined ? "" : usedLine(item.last_used, now) };
}

const ROW = 52;

/** Props of {@link FillPopover}. */
export type FillPopoverProps = {
  /** What to show. */
  state: FillState;
  /** The focused field in window px: the panel opens under it, above it when there is no room, and never covers it. */
  anchor: DOMRect;
  /** The site the page is on, named when an item for another site asks to be confirmed. */
  host: string;
  now: number;
  /** Asks the owner to unlock Chaavi and reads the list again; shown on the locked state. */
  onUnlock?: () => void;
  /** Fills the item; `confirmOrigin` when it is for another site. Rejects with the reason. */
  onFill: (item: NasWebFillItem, confirmOrigin?: string) => Promise<void>;
  /** Click out, Escape, a fill done, or a layout the anchor cannot follow. */
  onDismiss: () => void;
  /** Draw only the panel, filling the view it is in, for a view that is itself the popover (the overlay above a running page). */
  inline?: boolean;
};

/**
 * The Chaavi fill popover, drawn by Thaali over the page under the field the person focused. One row per login for this site, most recently used first, then logins for other
 * sites apart and a login asking to be confirmed; a card or a passkey is one click, with no gate in v1. Up and Down move, Enter fills, Escape or a click
 * outside dismisses it (no button for that). Nothing here ever holds a secret: a row is an id and what is safe to say about it.
 */
export function FillPopover({ state, anchor, host, now, onFill, onUnlock, onDismiss, inline = false }: FillPopoverProps) {
  const surface = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState<NasWebFillItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useDismiss({ open: true, onDismiss, surface, outside: true });
  useEffect(() => {
    // The search field has the keyboard so typing filters at once; Down moves into the list.
    const target = surface.current?.querySelector<HTMLElement>(state.kind === "offer" && asking === null ? "input" : "button:not(:disabled)");
    target?.focus({ preventScroll: true });
  }, [state.kind, asking]);

  const [query, setQuery] = useState("");
  const offer = state.kind === "offer" ? state.offer : null;
  const groups = offer === null ? [] : groupByMatch(offer.items, query);
  const count = groups.reduce((sum, group) => sum + group.items.length, 0);
  const height = state.kind === "offer" ? 52 + count * ROW + groups.length * 26 + (count === 0 ? 48 : 0) : 92;
  const flip = anchor.bottom + GAP + height > window.innerHeight - EDGE;
  const left = Math.max(EDGE, Math.min(anchor.left, window.innerWidth - WIDTH - EDGE));
  const top = flip ? Math.max(EDGE, anchor.top - GAP - height) : anchor.bottom + GAP;

  const choose = async (item: NasWebFillItem, confirmed: boolean) => {
    if (item.match === "other" && item.type !== "card" && !confirmed) {
      setAsking(item);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onFill(item, item.match === "other" && item.type !== "card" ? host : undefined);
      onDismiss();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  };

  const move = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = [...(surface.current?.querySelectorAll<HTMLElement>('input, button[role="menuitem"]:not(:disabled)') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    }
  };

  const row = (item: NasWebFillItem, index: number) => {
    const { who, used } = detailOf(item, now);
    return (
      <motion.button
        key={item.id}
        type="button"
        role="menuitem"
        disabled={busy}
        data-nav=""
        onClick={() => void choose(item, false)}
        style={{ height: ROW }}
        className="web-row ui-trans ui-hover-fill outline-none"
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0, transition: { delay: Math.min(index, 8) * 0.025, duration: 0.18 } }}
        exit={{ opacity: 0, transition: { duration: 0.1 } }}
      >
        <span className="flex size-8 flex-none items-center justify-center rounded-[10px] bg-sage-fill text-sage-text">
          <Icon name={ICONS[item.type]} size={16} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Truncate text={item.name} className="text-[14px] font-medium text-ink" />
          {who === "" && used === "" ? null : <Truncate text={[who, used].filter((part) => part !== "").join(" · ")} className="text-[12px] text-ink-muted" />}
        </span>
      </motion.button>
    );
  };

  const body = () => {
    if (asking !== null) {
      return (
        <div className="flex flex-col gap-3 p-3">
          <p className="text-[13px] leading-[19px] text-ink">
            <span className="font-medium">{asking.name}</span> is saved for a different site than {host}. Fill it here anyway?
          </p>
          <div className="flex justify-end gap-2">
            <Button tone="quiet" size="md" onClick={() => setAsking(null)}>Back</Button>
            <Button tone="danger" size="md" disabled={busy} autoFocus onClick={() => void choose(asking, true)}>Fill anyway</Button>
          </div>
        </div>
      );
    }
    switch (state.kind) {
      case "loading":
        return (
          <div className="flex flex-col gap-2 p-4" aria-busy="true" aria-label="Loading logins">
            <span className="h-3 w-2/3 animate-pulse rounded bg-rule" />
            <span className="h-3 w-1/2 animate-pulse rounded bg-rule" />
          </div>
        );
      case "locked":
        return (
          <div className="flex flex-col items-start gap-3 p-4">
            <p className="text-[13px] text-ink-muted">Chaavi is locked</p>
            {onUnlock === undefined ? null : (
              <Button tone="fill" size="md" onClick={onUnlock}>
                Unlock
              </Button>
            )}
          </div>
        );
      case "unconfigured":
        return <p className="p-4 text-[13px] text-ink-muted">Chaavi is not set up on this box yet</p>;
      case "unreachable":
        return <p className="p-4 text-[13px] text-ink-muted">Chaavi is not answering</p>;
      case "frozen":
        return <p className="p-4 text-[13px] text-ink-muted">Wake the tab to fill it</p>;
      case "offer": {
        let index = 0;
        return (
          <>
            <div className="px-2 pt-2 pb-1">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search Chaavi"
                aria-label="Search Chaavi"
                spellCheck={false}
                autoComplete="off"
                className="cinp h-8 w-full rounded-[10px] bg-[var(--hl-hover)] px-3 text-[13px] text-ink"
              />
            </div>
            {count === 0 ? <p className="px-4 py-3 text-[13px] text-ink-muted">{query === "" ? `Nothing saved for ${host}` : "No match"}</p> : null}
            <AnimatePresence initial>
              {groups.map((group) => (
                <div key={group.id}>
                  <div className="ui-label px-3 pt-2 pb-1">{group.title}</div>
                  {group.items.map((item) => row(item, index++))}
                </div>
              ))}
            </AnimatePresence>
          </>
        );
      }
    }
  };

  const panel = (
    <AnimatePresence>
      <div key="fill" ref={surface} style={inline ? { width: WIDTH } : { position: "fixed", left, top, width: WIDTH, zIndex: "var(--z-menu)" }} onKeyDown={move}>
        <motion.div role="menu" aria-label="Fill from Chaavi" className="floating menu-panel" style={{ maxHeight: "calc(100vh - 24px)", overflowY: "auto", transformOrigin: `${flip ? "bottom" : "top"} left`, animation: "none" }} {...MENU}>
          {body()}
          {error === null ? null : (
            <p role="alert" className="px-3 pb-3 text-[12px] text-error [overflow-wrap:anywhere]" data-selectable>
              {error}
            </p>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
  return inline ? panel : createPortal(panel, document.body);
}
