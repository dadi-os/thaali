import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Caret } from "../../../shared/ui/Caret";
import { Icon } from "../../../shared/ui/Icon";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { ProcessingMark } from "./ProcessingMark";
import { carry, inFlight, land, leave, leftWords, say } from "./flight";
import { useRetyped } from "./Retype";
import { useReducedMotion } from "motion/react";

/** What the pill says it is: the agent working or waiting now, or a block of work that finished or failed. */
export type PillKind = "working" | "waiting" | "worked" | "failed";

/** The pill's height in px. See WorkPill.md. */
export const PILL_H = 32;

/** How long a body takes to fold, in ms; the CSS transition in index.css is the same. */
const FOLD_MS = 220;

/** Props of {@link WorkPill}. */
export type WorkPillProps = {
  kind: PillKind;
  /** The pill's words: "working", "Worked for 3 min". */
  label: string;
  /** Quieter words after them: " · 6 tool calls · 264k tokens". */
  quiet?: string;
  /** What follows the words: the agent's browser tabs and terminals, which may be buttons of their own (they are not inside the pill's button). */
  glyphs?: ReactNode;
  /** Hover content; the pill is not a tooltip anchor without it. */
  tooltip?: ReactNode;
  /** What the pill opens onto; without it (and without a `summary`) the pill only shows. */
  body?: ReactNode;
  /** The pinned top of the open pill: it stays in view while the body under it scrolls (the live pill's status: now, how long, what it waits on). */
  summary?: ReactNode;
  bodyLabel?: string;
  /** Which way it grows: `down` in the thread, below its header; `up` above the composer, over the thread, with its header staying where it was. */
  grow: "down" | "up";
  /** Told when the pill opens or shuts. */
  onOpenChange?: (open: boolean) => void;
  /** The open body keeps its newest line in view unless the reader scrolled up. */
  follow?: boolean;
  /**
   * The block this pill carries. A pill with `leaves` records where it was when it goes, and the pill with `lands` for the same
   * block starts there and travels to its place in the thread.
   */
  flight?: { blockId: string; as: "leaves" | "lands" };
};

/**
 * The one status pill: the live pill above the composer and every "Worked for" block in the thread are this object. A soft
 * glass capsule (32 px, one line of 13 px type: glyph, words, quieter facts). Pressing it opens it: the capsule becomes the wider
 * card at once and its body unfolds with one CSS transition (grid rows and opacity, no JS animation, no measuring). A block that
 * has never been opened draws no body at all. A pill that `lands` for a block whose live pill `leaves` fades and rises into
 * place. All of it is in WorkPill.md; Khisso's port copies it.
 */
export function WorkPill({ kind, label, quiet, glyphs, tooltip, body, summary, bodyLabel, grow, follow = false, flight, onOpenChange }: WorkPillProps) {
  const up = grow === "up";
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const opens = body !== undefined || summary !== undefined;
  const shown = open && opens;
  const reduced = useReducedMotion() ?? false;
  const blockId = flight?.blockId;
  const [arrived] = useState(() => flight?.as === "lands" && flight.blockId !== undefined && inFlight(flight.blockId));
  const leaves = flight?.as === "leaves";
  // A block that lands rewrites the live pill's last words ("working") into its own, as one line.
  const [left] = useState(() => (arrived && blockId !== undefined ? leftWords(blockId) : undefined));
  const typed = useRetyped(label + (quiet ?? ""), left, reduced);
  const shownLabel = typed.slice(0, label.length);
  const shownQuiet = typed.slice(label.length);
  const bodyId = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  // The first opening mounts the body shut and opens it a frame later, so the transition has something to run from.
  const change = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
    if (next && !mounted) {
      setMounted(true);
    }
  };
  const [expanded, setExpanded] = useState(false);
  // A block's card keeps its open width until its body has folded away, so it never shows a collapsed body in a capsule that is already narrow.
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (shown || !mounted) {
      setClosing(false);
      return undefined;
    }
    setClosing(true);
    const timer = window.setTimeout(() => setClosing(false), window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : FOLD_MS);
    return () => window.clearTimeout(timer);
  }, [shown, mounted]);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shown || !up) {
      return undefined;
    }
    const away = (event: PointerEvent) => {
      if (root.current !== null && event.target instanceof Node && !root.current.contains(event.target)) {
        change(false);
      }
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  });
  useEffect(() => {
    if (!shown) {
      setExpanded(false);
      return undefined;
    }
    const frame = requestAnimationFrame(() => setExpanded(true));
    return () => cancelAnimationFrame(frame);
  }, [shown]);

  useLayoutEffect(() => {
    if (arrived && blockId !== undefined) {
      land(blockId);
    }
  }, [arrived, blockId]);
  useLayoutEffect(() => {
    if (!leaves || blockId === undefined) {
      return undefined;
    }
    carry(blockId);
    return () => leave(blockId);
  }, [leaves, blockId]);
  useLayoutEffect(() => {
    if (leaves && blockId !== undefined) {
      say(blockId, label);
    }
  }, [leaves, blockId, label]);

  useEffect(() => {
    const pane = scroller.current;
    const content = inner.current;
    if (!shown || !follow || pane === null || content === null) {
      return undefined;
    }
    pinned.current = true;
    const stay = () => {
      if (pinned.current) {
        pane.scrollTop = pane.scrollHeight;
      }
    };
    const onScroll = () => {
      pinned.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 24;
    };
    const observer = new ResizeObserver(stay);
    observer.observe(content);
    pane.addEventListener("scroll", onScroll);
    stay();
    return () => {
      observer.disconnect();
      pane.removeEventListener("scroll", onScroll);
    };
  }, [shown, follow]);

  const live = kind === "working" || kind === "waiting";
  const glyph =
    live ? (
      <ProcessingMark parked={kind === "waiting"} />
    ) : kind === "failed" ? (
      <Icon name="alert" size={13} />
    ) : kind === "worked" ? (
      <span className="work-pill__bolt">
        <Icon name="bolt" size={11} style={{ fill: "currentColor", strokeLinejoin: "round" }} />
      </span>
    ) : null;
  // The face lies over the pill's own button and lets the pointer through to it, so the tools after the words can be buttons of their own.
  const face = (
    <span className="work-pill__face">
      {glyph}
      <span className="min-w-0 truncate">
        <span key={live ? label : undefined} className={`work-pill__word ${live ? "work-pill__swap" : ""}`}>{shownLabel}</span>
        {shownQuiet === "" ? null : <span className="work-pill__quiet">{shownQuiet}</span>}
      </span>
      {glyphs}
      {!opens ? null : <Caret points={shown ? "down" : up ? "up" : "right"} line="row" />}
    </span>
  );
  const head = !opens ? (
    <span role="status" aria-label={label} className="work-pill__head">
      {face}
    </span>
  ) : (
    <span className="work-pill__head">
      <button type="button" className="work-pill__head--button ui-trans" aria-label={`${label}${quiet ?? ""}`} aria-expanded={shown} aria-controls={shown ? bodyId : undefined} onClick={() => change(!open)} />
      {face}
    </span>
  );
  const wide = shown || closing;
  const bodyEl =
    mounted && opens ? (
      <div className={up ? "work-panel" : "work-pill__fold"} data-expanded={expanded ? "" : undefined}>
        <div className={up ? "work-panel__clip" : "min-h-0 overflow-hidden"}>
          <div id={bodyId} role="region" aria-label={bodyLabel ?? label} className="flex min-h-0 flex-col">
            {summary === undefined ? null : <div className="work-pill__summary">{summary}</div>}
            {body === undefined ? null : (
              <div ref={scroller} className="work-pill__body scroll">
                <div ref={inner}>{body}</div>
              </div>
            )}
          </div>
        </div>
      </div>
    ) : null;
  const pill = (
    <div className={`work-pill ${up ? "" : "w-full"} work-pill--${kind} ${up ? "work-pill--float" : ""} ${arrived ? "work-pill--land" : ""} flex ${up ? "" : "flex-col"}`} data-open={!up && wide ? "" : undefined} data-grow={grow}>
      {tooltip === undefined ? head : (
        <Tooltip className="flex w-full justify-center" content={tooltip}>
          {head}
        </Tooltip>
      )}
      {up ? null : bodyEl}
    </div>
  );
  return (
    <div
      ref={root}
      className={up ? "relative flex" : "flex w-full justify-center"}
      style={up ? { height: PILL_H } : undefined}
      onKeyDown={(event) => {
        if (event.key === "Escape" && shown) {
          change(false);
          event.stopPropagation();
        }
      }}
    >
      {up ? (
        // The floating pill is out of flow, so a hidden twin of the shut pill gives the row its width (without it the row is 0 wide and the pill a 2 px line).
        <div aria-hidden className={`work-pill work-pill--${kind} pointer-events-none invisible flex-none`} style={{ height: PILL_H }}>
          <span className="work-pill__head">{face}</span>
        </div>
      ) : null}
      {up ? (
        // The live pill keeps its capsule whether open or shut; its body is a card that rises from just above it.
        <div className="absolute bottom-0 left-1/2 w-max -translate-x-1/2">
          {pill}
          {bodyEl}
        </div>
      ) : (
        <div className={`max-w-full ${wide ? "w-full" : "w-max"}`}>{pill}</div>
      )}
    </div>
  );
}
