import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { pushToast } from "../../../contexts/toasts";
import { browserEngine, focusApp } from "../../../shared/desktop/browser";
import { MenuScopeContext, useMenuAction, type MenuScope } from "../../../shared/desktop/menu";
import { dragKey, pressDrag, type Carried } from "../../../shared/interaction/drag";
import { IconButton } from "../../../shared/ui/Button";
import { Icon } from "../../../shared/ui/Icon";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { PaneStage } from "../command/stage";
import { failureWords } from "../data/failure";
import { useWebActions } from "../data/useWebActions";
import { usePlaces } from "../file/places";
import { pageViews } from "../local/pageViews";
import { isAway } from "../pin";
import { TabMark } from "../sidebar";
import { isSystemOwned, tabName } from "../tree";
import { SEAM, dividersOf, fits, hasLeaf, layoutFor, leavesOf, neighbour, rectsOf, resizedWithin, sameLayout, sharesAt, snapped, type Box, type Divider, type Layout, type Side } from "./layout";
import { isComposed, panesOf } from "./model";
import { BED, focusedPane, getView, layoutOf, setFilled, setFocusedPane, setPending, spotOf, subscribeView } from "./view";
import { useViewDrop } from "./drop";

/** How tall a pane's cap is, in px. */
export const CAP = 26;
/** The radius of a pane's corners while it is an island, in px; a page's view has its bottom corners rounded by the same. */
const ISLAND = 10;
/** The height the pager takes at the foot of a view too small for its panes, in px. */
const PAGER = 30;
/** How far an arrow key moves a divider, in px; with Shift, {@link STEP_FAR}. */
const STEP = 16;
const STEP_FAR = 64;
/** How long panes take to glide to a new arrangement, in ms (`--cmd-move`). */
const GLIDE_MS = 260;

/** The menu items that are the whole tab's while it shows several panes: no pane answers them. */
const WHOLE: ReadonlySet<string> = new Set(["tab.new", "tab.next", "tab.prev", "tab.hide", "tab.close", "tab.delete", "tab.pin", "tab.reopen", "tab.fullscreen"]);
const NONE: ReadonlySet<string> = new Set();

/** The tab surfaces that one instance serves in turn, so a tab that joins a view keeps the surface it had. */
const slotKind = (tab: NasWebTab) => (tab.kind === "web" ? (tab.where === "local" ? "local" : "box") : tab.kind === "file" ? "file" : null);

/** Gives each pane the key of the surface it keeps for as long as it is on show: the shared one of its kind when that is free, else one of its own. */
function useSlotKeys(panes: readonly NasWebTab[]): Map<string, string> {
  const held = useRef(new Map<string, string>());
  return useMemo(() => {
    const next = new Map<string, string>();
    const taken = new Set<string>();
    for (const pane of panes) {
      const key = held.current.get(pane.id);
      if (key !== undefined && (key === pane.id || key.startsWith(`${slotKind(pane)}`))) {
        next.set(pane.id, key);
        taken.add(key);
      }
    }
    for (const pane of panes) {
      if (!next.has(pane.id)) {
        const kind = slotKind(pane);
        const key = kind === null ? pane.id : taken.has(kind) ? `${kind}:${pane.id}` : kind;
        next.set(pane.id, key);
        taken.add(key);
      }
    }
    held.current = next;
    return next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panes.map((pane) => `${pane.id}:${slotKind(pane)}`).join(" ")]);
}

const px = (box: Box): CSSProperties => ({ left: Math.round(box.x), top: Math.round(box.y), width: Math.round(box.x + box.width) - Math.round(box.x), height: Math.round(box.y + box.height) - Math.round(box.y) });

/** Props of {@link PaneField}. */
export type PaneFieldProps = {
  /** The tab on show: a composed tab, or any other, which is one pane. */
  host: NasWebTab;
  tree: NasWebTree;
  /** The surface of one tab: its page, its file, its shell. */
  surface: (tab: NasWebTab) => ReactNode;
};

/**
 * What is under a tab's header: its surface, or for a composed tab its panes, each in the share of the view its arrangement gives it, with a cap that names it and a seam between neighbours that is the divider.
 * One pane has the focus: the header, the address bar, the menu's items and the keys are that pane's, and the others go on running. A press in a pane, or Option+Command with an arrow, moves the focus.
 * A tab that is no composed tab is drawn the same way as one pane with no cap, so a tab dropped beside it, or `:split`, makes room by moving what is already there.
 * While the view is too small for every pane, one is shown at a time and a pager at its foot says which.
 */
export function PaneField({ host, tree, surface }: PaneFieldProps) {
  const web = useWebActions();
  const view = useSyncExternalStore(subscribeView, getView);
  const here = usePlaces();
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const composed = isComposed(host);
  const owned = isSystemOwned(tree, host.workspace_id);
  const panes = useMemo(() => (composed ? panesOf(tree, host) : [host]), [composed, tree, host]);
  const keys = useSlotKeys(panes);
  const base = layoutOf(host);
  const focused = composed ? focusedPane(host, view) : host.id;

  /** The arrangement while a divider is held: the box's own is not drawn over it until it is let go. */
  const [held, setHeld] = useState<{ host: string; layout: Layout; snapped: boolean } | null>(null);
  const resting = held !== null && held.host === host.id && sameLeaves(held.layout, base) ? held.layout : base;
  const pending = view.pending !== null && view.pending.host === host.id && hasLeaf(base, view.pending.beside) ? view.pending : null;
  const preview = view.preview !== null && view.preview.host === host.id ? view.preview : null;
  /** Several panes, or one about to be joined, are islands: each set in from the view's edges and from the others by the seam's width. One tab alone has the whole view. */
  const islands = composed || pending !== null || (preview !== null && preview.layout !== null && leavesOf(preview.layout).length > 1);
  const inset: Box = { x: SEAM, y: SEAM, width: Math.max(0, size.width - 2 * SEAM), height: Math.max(0, size.height - 2 * SEAM) };
  const field: Box = islands ? inset : { x: 0, y: 0, width: size.width, height: size.height };
  const roomy = size.width === 0 || fits(resting, field);
  const filled = composed ? (view.filled.get(host.id) ?? null) : null;
  /** The pager of a view too small for its panes has the foot of the view; the pane on show ends above it. */
  const paged = composed && !roomy && filled === null && preview === null && pending === null;
  const box: Box = paged ? { ...field, height: Math.max(0, field.height - PAGER) } : field;
  const clips = useSyncExternalStore(pageViews.onClips, pageViews.clips);
  /** One pane has the view: asked for (Fill view), or because the view is too small for all of them. */
  const alone = preview === null && pending === null && composed ? (filled !== null && hasLeaf(base, filled) ? filled : roomy ? null : focused) : null;
  const drawn: Layout = preview?.layout ?? (pending !== null ? (layoutFor(resting, BED, spotOf(pending)) ?? resting) : alone !== null ? { pane: alone } : resting);
  const rects = rectsOf(drawn, box);
  /** What a drag would put in the bed, named there as it will be once it lands. */
  const arriving = preview?.coming === undefined ? undefined : { label: preview.coming.label, tab: tree.tabs.find((tab) => tab.id === preview.coming?.tab) };
  const capped = composed || leavesOf(drawn).length > 1;
  const shown = panes.filter((pane) => rects.has(pane.id));

  useLayoutEffect(() => {
    const element = root.current;
    if (element === null) {
      return undefined;
    }
    const measure = () => setSize((was) => (was.width === element.clientWidth && was.height === element.clientHeight ? was : { width: element.clientWidth, height: element.clientHeight }));
    measure();
    if (typeof ResizeObserver === "undefined") {
      return undefined;
    }
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  // The pages among the panes are on screen together, and only the pane with the focus may take the keyboard.
  const pages = shown.filter((pane) => pane.kind === "web" && pane.where === "local").map((pane) => pane.id);
  const pageKey = pages.join(" ");
  useLayoutEffect(() => {
    pageViews.together(pages, focused, capped ? ISLAND : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageKey, focused, capped]);
  useEffect(() => () => pageViews.together([], null), []);

  // Panes gliding to a new arrangement move without being resized by anything their own observers are sure to see: the page views follow them frame by frame.
  const drawnKey = JSON.stringify(drawn);
  useEffect(() => {
    if (pages.length === 0) {
      return undefined;
    }
    let frame = 0;
    const until = performance.now() + GLIDE_MS + 80;
    const follow = () => {
      pageViews.measure();
      if (performance.now() < until) {
        frame = requestAnimationFrame(follow);
      }
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawnKey, pageKey, size.width, size.height]);

  // A press in a page is the engine's to tell: the focus follows it.
  useEffect(() => {
    if (!composed) {
      return undefined;
    }
    let off: (() => void) | undefined;
    let stopped = false;
    const ids = new Set(panes.map((pane) => pane.id));
    void Promise.resolve()
      .then(() => browserEngine().subscribe((event) => (event.kind === "focus" && ids.has(event.tab) ? setFocusedPane(host.id, event.tab) : undefined)))
      .then((unlisten) => (stopped ? unlisten() : (off = unlisten)), () => undefined);
    return () => {
      stopped = true;
      off?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composed, host.id, panes.map((pane) => pane.id).join(" ")]);

  /** Moves the focus to a pane and the keyboard with it: into its page, or into what the app draws for it. */
  const focus = (id: string) => {
    setFocusedPane(host.id, id);
    const pane = panes.find((one) => one.id === id);
    if (pane?.kind === "web" && pane.where === "local") {
      pageViews.focus(id);
      return;
    }
    void focusApp()
      .catch(() => undefined)
      .then(() => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-pane="${CSS.escape(id)}"]`)?.querySelector<HTMLElement>("textarea, .cm-content, [data-pane-body] [tabindex]")?.focus()));
  };
  const step = (side: Side) => {
    if (focused === null) {
      return;
    }
    if (alone !== null) {
      // One pane at a time: the arrows page through them in reading order.
      const order = leavesOf(base);
      const to = order[(order.indexOf(focused) + (side === "left" || side === "up" ? order.length - 1 : 1)) % order.length];
      if (to !== undefined) {
        if (filled !== null) {
          setFilled(host.id, to);
        }
        focus(to);
      }
      return;
    }
    const to = neighbour(resting, focused, side);
    if (to !== null) {
      focus(to);
    }
  };
  const several = composed && panes.length > 1;
  useMenuAction("pane.left", () => step("left"), several);
  useMenuAction("pane.right", () => step("right"), several);
  useMenuAction("pane.up", () => step("up"), several);
  useMenuAction("pane.down", () => step("down"), several);
  useMenuAction("pane.fill", () => setFilled(host.id, filled === null ? focused : null), several && focused !== null && roomy);
  // Leaving a tab gives its view back to all its panes.
  useEffect(() => () => setFilled(host.id, null), [host.id]);
  useEffect(() => () => setPending(null), [host.id]);

  // A drop is planned in the field the islands will have, whether or not they are islands yet.
  useViewDrop({ host, tree, root, layout: resting, box: inset, narrow: composed && !roomy });

  const release = (layout: Layout) => {
    setHeld({ host: host.id, layout, snapped: false });
    if (!sameLayout(layout, base, 0)) {
      void web.resize(host.id, layout).catch((error) => pushToast({ key: "web-composed", tone: "error", title: "Couldn’t move the divider", body: failureWords(error) }));
    }
  };
  // What was let go is shown until the tree holds it; after that the tree is what is drawn.
  useEffect(() => {
    if (held !== null && (held.host !== host.id || sameLayout(held.layout, base, 0) || !sameLeaves(held.layout, base))) {
      setHeld(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(base), host.id]);

  const dividers = composed && alone === null && preview === null && pending === null && !owned ? dividersOf(resting, box) : [];
  /** When a key was last pressed in the view: the focus follows the keyboard into another pane, and a surface that takes the keyboard for itself as it is drawn (a shell does) is not followed. */
  const keyed = useRef(0);
  // The view's own box changing (the first measure, the window, a sidebar) is followed at once; only a new arrangement glides.
  const sizedAs = useRef(size);
  const still = sizedAs.current !== size || held !== null;
  useEffect(() => {
    sizedAs.current = size;
  }, [size]);
  const order = leavesOf(base);
  const scopes = useRef(new Map<string, MenuScope>());
  const scopeOf = (active: boolean, whole: boolean): MenuScope => {
    const key = `${active}${whole}`;
    let scope = scopes.current.get(key);
    if (scope === undefined) {
      scope = { active, yields: whole ? WHOLE : NONE };
      scopes.current.set(key, scope);
    }
    return scope;
  };
  const bed = rects.get(BED);
  /** F6 walks the caps and the dividers, which is how the keyboard reaches a divider. */
  const cycle = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "F6" || !composed) {
      return;
    }
    const stops = [...(root.current?.querySelectorAll<HTMLElement>(".pane-cap, .pane-seam") ?? [])];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const to = stops[(at + (event.shiftKey ? stops.length - 1 : 1) + stops.length) % stops.length];
    if (to !== undefined) {
      event.preventDefault();
      to.focus();
    }
  };
  return (
    <div ref={root} className="panes" onKeyDown={cycle} onKeyDownCapture={() => (keyed.current = performance.now())} onTransitionEnd={pageViews.measure} role={composed ? "group" : undefined} aria-label={composed ? tabName(host) : undefined} data-drop={owned ? undefined : `view:${host.id}`} data-still={still ? "" : undefined} data-composed={capped ? "" : undefined} style={{ "--island": `${ISLAND}px`, "--seam": `${SEAM}px` } as CSSProperties} data-refuse={preview?.refuse !== undefined ? "" : undefined}>
      {[...shown]
        .sort((a, b) => (keys.get(a.id) ?? "").localeCompare(keys.get(b.id) ?? ""))
        .map((pane) => {
          const on = pane.id === focused;
          return (
            <MenuScopeContext.Provider key={keys.get(pane.id)} value={scopeOf(on, composed)}>
              <PaneStage mute={!on}>
                <section
                  className="pane"
                  data-pane={pane.id}
                  data-focused={capped && on ? "" : undefined}
                  data-square={capped && !clips && pane.kind === "web" && pane.where === "local" ? "" : undefined}
                  role={capped ? "region" : undefined}
                  aria-label={capped ? tabName(pane) : undefined}
                  style={px(rects.get(pane.id)!)}
                  onPointerDownCapture={composed && !on ? () => setFocusedPane(host.id, pane.id) : undefined}
                  onFocusCapture={composed && !on ? (event) => (performance.now() - keyed.current < 400 ? setFocusedPane(host.id, pane.id) : (event.target as HTMLElement).blur()) : undefined}
                >
                  {capped ? (
                    <Cap
                      pane={pane}
                      host={host}
                      focused={on}
                      away={host.pinned && isAway(pane, { file: here(pane.id) })}
                      filled={filled === pane.id}
                      canFill={several && roomy}
                      movable={composed && !owned}
                      onFocus={() => focus(pane.id)}
                      onFill={() => setFilled(host.id, filled === pane.id ? null : pane.id)}
                      onHome={() => void web.goHome(pane).catch((error) => pushToast({ key: "web-composed", tone: "error", title: "Couldn’t go back", body: failureWords(error) }))}
                    />
                  ) : null}
                  <div className="pane__body" data-pane-body="">
                    {surface(pane)}
                  </div>
                </section>
              </PaneStage>
            </MenuScopeContext.Provider>
          );
        })}
      {bed === undefined ? null : (
        <div className="pane-bed" data-drop="bed" style={px(bed)} aria-hidden>
          <div className="pane-cap" data-focused="">
            <svg className="pane-bed__leaf" width="12" height="12" viewBox="0 0 24 24">
              <path d="M21 3C10 4 4 10.5 4 20c9.5 0 16-5.5 17-17z" fill="currentColor" />
            </svg>
            {arriving === undefined ? null : (
              <>
                <span className="pane-cap__mark">{arriving.tab === undefined ? <Icon name="doc" size={14} /> : <TabMark tab={arriving.tab} size={14} />}</span>
                <span className="pane-cap__name">{arriving.label}</span>
              </>
            )}
          </div>
        </div>
      )}
      {dividers.map((divider) => (
        <Seam key={`${divider.path.join(".")}:${divider.index}`} divider={divider} layout={resting} box={box} pinned={host.pinned_layout} snappedNow={held?.snapped === true} onMove={(layout, snap) => setHeld({ host: host.id, layout, snapped: snap })} onRelease={release} />
      ))}
      {paged && alone !== null ? (
        <nav className="pane-pager" aria-label="Panes">
          <IconButton icon="back" label="Previous pane" shortcut="mod+alt+arrowleft" iconSize={14} onClick={() => step("left")} />
          <span>
            {tabName(panes.find((pane) => pane.id === alone) ?? host)} · {order.indexOf(alone) + 1} of {order.length}
          </span>
          <IconButton icon="chevron" label="Next pane" shortcut="mod+alt+arrowright" iconSize={14} onClick={() => step("right")} />
        </nav>
      ) : null}
    </div>
  );
}

const sameLeaves = (a: Layout, b: Layout) => {
  const left = leavesOf(a);
  const right = leavesOf(b);
  return left.length === right.length && left.every((id, index) => right[index] === id);
};

/**
 * A pane's cap: its mark and its name, with the line over it that says it has the focus. A press gives it the focus, a double-click takes a pinned pane back to its own pin, and dragging it moves the pane:
 * to another place in the view, onto another cap to change places, or out of the view, which is the one way a pane leaves.
 */
function Cap({ pane, host, focused, away, filled, canFill, movable, onFocus, onFill, onHome }: { pane: NasWebTab; host: NasWebTab; focused: boolean; away: boolean; filled: boolean; canFill: boolean; movable: boolean; onFocus: () => void; onFill: () => void; onHome: () => void }) {
  const carried: Carried = { kind: "tab", id: pane.id, label: tabName(pane), data: { workspace: pane.workspace_id, pane: host.id } };
  return (
    <div
      className="pane-cap"
      data-drag={movable ? dragKey(carried) : undefined}
      data-drop={movable ? `cap:${pane.id}` : undefined}
      data-focused={focused ? "" : undefined}
      onPointerDown={movable ? (event: ReactPointerEvent<HTMLDivElement>) => pressDrag(event, carried) : undefined}
      tabIndex={0}
      onClick={onFocus}
      onKeyDown={(event) => (event.key === "Enter" && event.target === event.currentTarget ? onFocus() : undefined)}
      onDoubleClick={pane.pinned ? onHome : undefined}
    >
      <span className="pane-cap__mark" data-drag-mark="">
        <TabMark tab={pane} size={14} />
      </span>
      <span className="pane-cap__name" data-drag-label="">
        {tabName(pane)}
      </span>
      {away ? <span className="pane-cap__away" role="img" aria-label="Away from its pin" /> : null}
      {canFill ? <IconButton icon={filled ? "restore" : "expand"} label={filled ? "Show all panes" : "Fill view"} shortcut="mod+alt+enter" iconSize={13} className="pane-cap__fill" onClick={onFill} /> : null}
    </div>
  );
}

/**
 * The seam between two panes, which is their divider: nothing is drawn at rest, a short handle on hover and while it is held. Dragging it resizes the two panes it is between and is written once, when it is let go;
 * it catches at the half, the thirds and the pinned ratio unless Option is held, and a double-click puts it back at the pinned ratio, or the even one. With the keyboard the arrows move it, Shift by more, and Enter puts it back.
 */
function Seam({ divider, layout, box, pinned, snappedNow, onMove, onRelease }: { divider: Divider; layout: Layout; box: Box; pinned: Layout | undefined; snappedNow: boolean; onMove: (layout: Layout, snapped: boolean) => void; onRelease: (layout: Layout) => void }) {
  const row = divider.direction === "row";
  const { share, pair } = sharesAt(layout, divider.path, divider.index);
  const home = pinned === undefined || !sameLeaves(pinned, layout) ? undefined : sharesAt(pinned, divider.path, divider.index);
  const rest = home !== undefined && home.pair > 0 ? (home.share / home.pair) * pair : pair / 2;
  const [holding, setHolding] = useState(false);
  const latest = useRef(layout);
  latest.current = layout;
  const press = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    const element = event.currentTarget;
    element.setPointerCapture(event.pointerId);
    const from = row ? event.clientX : event.clientY;
    const began = share;
    setHolding(true);
    const move = (moved: PointerEvent) => {
      const asked = began + ((row ? moved.clientX : moved.clientY) - from) / divider.span;
      const caught = moved.altKey ? { share: asked, snapped: false } : snapped(asked, pair, divider.span, home === undefined ? undefined : rest);
      onMove(resizedWithin(layout, divider.path, divider.index, caught.share, box), caught.snapped);
    };
    const up = () => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
      setHolding(false);
      onRelease(latest.current);
    };
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", up);
  };
  const key = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const back = row ? "ArrowLeft" : "ArrowUp";
    const on = row ? "ArrowRight" : "ArrowDown";
    if (event.key === back || event.key === on) {
      event.preventDefault();
      const by = ((event.shiftKey ? STEP_FAR : STEP) / divider.span) * (event.key === on ? 1 : -1);
      onRelease(resizedWithin(layout, divider.path, divider.index, share + by, box));
    } else if (event.key === "Enter") {
      event.preventDefault();
      onRelease(resizedWithin(layout, divider.path, divider.index, rest, box));
    }
  };
  return (
    <div
      className="pane-seam"
      role="separator"
      tabIndex={0}
      aria-orientation={row ? "vertical" : "horizontal"}
      aria-label="Divider"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pair === 0 ? 50 : Math.round((share / pair) * 100)}
      data-dir={divider.direction}
      data-held={holding ? "" : undefined}
      data-snapped={holding && snappedNow ? "" : undefined}
      style={px(divider.rect)}
      onPointerDown={press}
      onDoubleClick={() => onRelease(resizedWithin(layout, divider.path, divider.index, rest, box))}
      onKeyDown={key}
    >
      <i aria-hidden />
    </div>
  );
}
