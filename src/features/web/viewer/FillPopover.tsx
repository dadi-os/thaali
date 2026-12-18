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
import { groupItems } from "./fill";

/** What the popover can show besides an offer. */
export type FillState = { kind: "offer"; offer: NasWebFillOffer } | { kind: "unconfigured" } | { kind: "unreachable" } | { kind: "frozen" };

const WIDTH = 360;
const GAP = 6;
const EDGE = 8;
const ICONS: Record<NasWebFillItem["type"], IconName> = { login: "key", card: "card", totp: "clock" };

/** What one row says under the item's name: the username, or the card's brand and last four, and on its own line when it was last used and by whom. */
function detailOf(item: NasWebFillItem, now: number): { who: string; used: string } {
  return { who: item.hint ?? item.username ?? "", used: item.last_used === undefined ? "" : usedLine(item.last_used, now) };
}

const rowHeight = (item: NasWebFillItem): number => (item.last_used === undefined ? 52 : 68);

/** Props of {@link FillPopover}. */
export type FillPopoverProps = {
  /** What to show. */
  state: FillState;
  /** The focused field in window px: the panel opens under it, above it when there is no room, and never covers it. */
  anchor: DOMRect;
  /** The site the page is on, named when an item for another site asks to be confirmed. */
  host: string;
  now: number;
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
export function FillPopover({ state, anchor, host, now, onFill, onDismiss, inline = false }: FillPopoverProps) {
  const surface = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState<NasWebFillItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useDismiss({ open: true, onDismiss, surface, outside: true });
  useEffect(() => {
    surface.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [state.kind, asking]);

  const offer = state.kind === "offer" ? state.offer : null;
  const groups = offer === null ? { here: [], other: [] } : groupItems(offer.items);
  const height = state.kind === "offer" ? 44 + [...groups.here, ...groups.other].reduce((sum, item) => sum + rowHeight(item), 0) + (groups.other.length > 0 ? 26 : 0) : 92;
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
    const items = [...(surface.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    }
  };

  const row = (item: NasWebFillItem) => (
    <button key={item.id} type="button" role="menuitem" disabled={busy} data-nav="" onClick={() => void choose(item, false)} style={{ height: rowHeight(item) }} className="web-row ui-trans ui-hover-fill outline-none">
      <span className="flex size-8 flex-none items-center justify-center rounded-[10px] bg-sage-fill text-sage-text">
        <Icon name={ICONS[item.type]} size={16} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Truncate text={item.name} className="text-[14px] font-medium text-ink" />
        {detailOf(item, now).who === "" ? null : <Truncate text={detailOf(item, now).who} className="text-[12px] text-ink-muted" />}
        {detailOf(item, now).used === "" ? null : <Truncate text={detailOf(item, now).used} className="text-[12px] text-ink-muted" />}
      </span>
    </button>
  );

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
      case "unconfigured":
        return <p className="p-4 text-[13px] text-ink-muted">Chaavi is not set up on this box yet</p>;
      case "unreachable":
        return <p className="p-4 text-[13px] text-ink-muted">Chaavi is not answering</p>;
      case "frozen":
        return <p className="p-4 text-[13px] text-ink-muted">Wake the tab to fill it</p>;
      case "offer":
        return (
          <>
            {groups.here.map(row)}
            {groups.other.length === 0 ? null : <div className="ui-label px-3 pt-2 pb-1">For other sites</div>}
            {groups.other.map(row)}
          </>
        );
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
