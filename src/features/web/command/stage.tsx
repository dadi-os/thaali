import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import leavesDark from "../../../assets/wallpaper/leaves-dark.png";
import leavesLight from "../../../assets/wallpaper/leaves-light.png";
import { ARRIVE_MS } from "../../../shared/motion";
import { IconButton } from "../../../shared/ui/Button";
import type { IconName } from "../../../shared/ui/Icon";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import type { FileTarget } from "../file/target";
import { hideChord } from "../actions";
import { getTabFullscreen, sendFullscreen, subscribeFullscreen } from "../local/fullscreen";
import { leaveTab } from "../paging";
import { CommandBar, type BarHandle } from "./CommandBar";
import { identityMark } from "./identity";
import type { SheetModel } from "./Sheet";

/** What the bar's sheet shows when it is drawn in a view of its own above a running page. */
export type CommandView = { is: "list"; model: SheetModel; listId: string };

/** What that view reports: the pointer came to a row, a row was pressed, a kind was picked, the list was scrolled near its end. */
export type CommandEvent = { op: "hover"; index: number } | { op: "choose"; index: number; beside: boolean } | { op: "more" };

/** Draws the bar's sheet above a running page, which the app's own drawing cannot cover. `at` is the sheet's top left corner and width in the window. */
export type SheetOver = {
  show: (view: CommandView, at: { left: number; top: number; width: number }, on: (event: CommandEvent) => void) => void;
  hide: () => void;
};

/** What the surface on show tells the bar about its tab. It is read when the bar acts, so a surface may hand a new object every render. */
export type StageHost = {
  /** What the field holds when the bar is pressed, when the tab's stored address is not it (a running page's is ahead of the tree's). */
  address?: string;
  /** Changes this tab in place: a page goes to an address, a file tab to a file or folder, a shell to a directory. */
  go?: (to: { kind: "web"; url: string } | { kind: "file"; target: FileTarget } | { kind: "shell"; cwd: string }) => void | Promise<void>;
  /** Why the tab cannot be changed from the bar now (a helper is working in it), or null. */
  blocked?: string | null;
  /** The folder a file tab is in, so what is near it is found first; and the places it showed before, newest first. */
  near?: string;
  recent?: readonly string[];
  /** The tab is loading what it shows (a page on its way): the bar's line runs until it is not. */
  loading?: boolean;
  /** How far that load has come, 0 to 1, when what loads it counts; the line follows it instead of advancing on its own. */
  loaded?: number | null;
  /** Hears that the bar is being typed in, and that it stopped. */
  onEditing?: (editing: boolean) => void;
  /** Where the sheet is drawn instead of in the page, while a native page is under it. */
  over?: SheetOver | null;
};

/** What the bar's key shows at rest in place of the kind's glyph, with the words that explain it. */
export type StageMark = { icon: IconName; words: string; warn?: boolean };

/** How the surface wants the header itself held: a page showing an element of its own full screen (a video) has the whole window, and the header is not drawn. Nothing else hides it. */
export type HeadHold = { hidden: boolean };

type Stage = {
  left: HTMLElement | null;
  right: HTMLElement | null;
  under: HTMLElement | null;
  display: HTMLElement | null;
  /** The header's own element, for whoever places something against it. */
  head: () => HTMLElement | null;
  host: { current: StageHost };
  setBlocked: (reason: string | null) => void;
  setLoading: (loading: boolean) => void;
  setLoaded: (loaded: number | null) => void;
  setHold: (hold: HeadHold | null) => void;
  /** Puts the keyboard in the bar with its address selected. */
  focusBar: () => void;
  /** Hears when a tab that has just become something has finished arriving; returns the function that stops listening. */
  onArrived: (listener: () => void) => () => void;
  /** Whether the tab on show is still arriving. */
  arriving: () => boolean;
};

const StageContext = createContext<Stage | null>(null);

/** The stage the surface is on. */
export function useStage(): Stage {
  const stage = useContext(StageContext);
  if (stage === null) {
    throw new Error("a tab surface is drawn outside its stage");
  }
  return stage;
}

/** Tells the bar about the tab on show (see {@link StageHost}). */
export function useStageHost(host: StageHost): void {
  const stage = useStage();
  const latest = useRef(host);
  latest.current = host;
  stage.host.current = host;
  const blocked = host.blocked ?? null;
  // Told before the first paint, so a tab's bar is never drawn once without its line.
  useLayoutEffect(() => stage.setBlocked(blocked), [stage, blocked]);
  const loading = host.loading === true;
  useLayoutEffect(() => stage.setLoading(loading), [stage, loading]);
  const loaded = host.loaded ?? null;
  useLayoutEffect(() => stage.setLoaded(loaded), [stage, loaded]);
  useLayoutEffect(() => {
    // The stage's parts arriving make a new stage value: what the last one's leaving cleared is told again (the same phase as the telling above, so a clearing never lands after it).
    stage.host.current = latest.current;
    return () => {
      stage.host.current = {};
      stage.setBlocked(null);
      stage.setLoading(false);
      stage.setLoaded(null);
    };
  }, [stage]);
}

const unheard = () => () => undefined;
const nothing = () => undefined;

/**
 * The stage as a pane without the focus has it: the header and the bar belong to the pane with the focus, so what this one would put there is not drawn and what it tells the bar is not heard.
 * With `mute` false the stage is the real one.
 */
export function PaneStage({ mute, children }: { mute: boolean; children: ReactNode }) {
  const stage = useStage();
  const quiet = useMemo<Stage>(
    () => ({ left: null, right: null, under: null, display: null, head: stage.head, host: { current: {} }, setBlocked: nothing, setLoading: nothing, setLoaded: nothing, setHold: nothing, focusBar: nothing, onArrived: unheard, arriving: () => false }),
    [stage.head],
  );
  return <StageContext.Provider value={mute ? quiet : stage}>{children}</StageContext.Provider>;
}

const slot = (pick: (stage: Stage) => HTMLElement | null) =>
  function StageSlot({ children }: { children: ReactNode }) {
    const at = pick(useStage());
    return at === null ? null : createPortal(children, at);
  };

/** The header's left: how the tab moves through what it showed (back, forward, reload). */
export const StageLeft = slot((stage) => stage.left);
/** The header's right: what the tab is doing, its menu, and last the way out of it. */
export const StageRight = slot((stage) => stage.right);
/** Under the header and part of it: a find bar, the line that runs while a page loads. */
export const StageUnder = slot((stage) => stage.under);
/** What the bar reads as while it is not being typed in: where the tab is. */
export const StageDisplay = slot((stage) => stage.display);

/** Where the leaves sit so their tips rise from under the idle bar, whatever the window's shape (the art is 16:9). */
function wallBox(width: number, height: number): { left: number; top: number; width: number; height: number } {
  const tip = Math.round(height * 0.4 + HERO.height / 2) + 58;
  const wide = Math.max(1, Math.min(width * 1.08, (height - tip) / (0.5625 * 0.9)));
  const tall = wide * 0.5625;
  return { left: (width - wide) / 2, top: tip - 0.065 * tall, width: wide, height: tall };
}

/** The bar on the blank page: its size, and how far from the stage's edges it keeps. */
export const HERO = { height: 58, width: 640, margin: 48, rest: 0.4, lifted: 0.17 };

/** Props of {@link TabStage}. */
export type TabStageProps = {
  tree: NasWebTree;
  /** The tab's surface: what is under the header. It fills the header through {@link StageLeft}, {@link StageRight}, {@link StageUnder} and {@link StageDisplay}. */
  children: ReactNode;
  /** The tab whose row the view is, when the tab on show is one of its panes (a composed tab): Hide acts on it. */
  whole?: NasWebTab;
} & (
  | { /** The tab on show. */ tab: NasWebTab }
  | {
      /** The blank page. */
      tab: null;
      /** The id the tab made from the blank page will carry, so the stage and its bar are the same objects before and after. */
      id: string;
      /** Where that tab goes, after `after` when it names a tab. */
      workspace: string;
      after?: string;
    }
);

/**
 * The frame every tab is shown in: one header and one bar, whatever the tab is. On the blank page, which is no tab, the bar stands alone over the leaves and is the whole page; when a tab is made from it the same bar
 * travels up into the header as one object, the header's parts arrive after it has seated and the tab's content rises under it. On a page, a file or a terminal the bar is the address: where the tab is,
 * and pressed, the same field that made it. The stage keeps the bar across kinds, so nothing is rebuilt as a tab changes.
 */
export function TabStage(props: TabStageProps) {
  const { tab, tree, children, whole } = props;
  const id = props.tab === null ? props.id : props.tab.id;
  const workspace = props.tab === null ? props.workspace : props.tab.workspace_id;
  const after = props.tab === null ? props.after : undefined;
  const root = useRef<HTMLDivElement>(null);
  const headEl = useRef<HTMLDivElement>(null);
  const slotEl = useRef<HTMLDivElement>(null);
  const bar = useRef<BarHandle>(null);
  const [left, setLeft] = useState<HTMLElement | null>(null);
  const [right, setRight] = useState<HTMLElement | null>(null);
  const [under, setUnder] = useState<HTMLElement | null>(null);
  const [display, setDisplay] = useState<HTMLElement | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  // A page at rest shows where it came from on the key: read from the tab itself, so it is there on the first frame.
  const mark = useMemo(() => (tab !== null && tab.kind === "web" ? identityMark(tab.url) : null), [tab]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState<number | null>(null);
  const [hold, setHoldState] = useState<HeadHold | null>(null);
  const host = useRef<StageHost>({});
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [dock, setDock] = useState({ left: 0, top: 8, width: 0 });
  const [lifted, setLifted] = useState(false);
  const fresh = tab === null;

  // A tab made from the blank page a moment ago arrives: the bar travels, then the header's parts and the content come in.
  const [seen, setSeen] = useState({ id, fresh });
  const [arrive, setArrive] = useState(false);
  /** The bar's last placing was a window resize or a tab switch, which is not travel. */
  const [still, setStill] = useState(true);
  const arriving = useRef(false);
  const arrived = useRef(new Set<() => void>());
  if (seen.id !== id || seen.fresh !== fresh) {
    const same = seen.id === id;
    setSeen({ id, fresh });
    setStill(!same);
    setArrive(same && seen.fresh && !fresh);
  }
  arriving.current = arrive;
  useEffect(() => {
    if (!arrive) {
      return undefined;
    }
    const timer = setTimeout(() => {
      arriving.current = false;
      setArrive(false);
      arrived.current.forEach((listener) => listener());
    }, ARRIVE_MS);
    return () => clearTimeout(timer);
  }, [arrive, id]);

  useLayoutEffect(() => {
    const stage = root.current;
    const space = slotEl.current;
    if (stage === null || space === null) {
      return undefined;
    }
    const measure = (resized: boolean) => {
      const box = stage.getBoundingClientRect();
      const at = space.getBoundingClientRect();
      if (resized) {
        setStill(true);
      }
      setSize((held) => (held.width === box.width && held.height === box.height ? held : { width: box.width, height: box.height }));
      setDock((held) => {
        const next = { left: Math.round(at.left - box.left), top: Math.round(at.top - box.top), width: Math.round(at.width) };
        return held.left === next.left && held.top === next.top && held.width === next.width ? held : next;
      });
    };
    measure(false);
    if (typeof ResizeObserver === "undefined") {
      return undefined;
    }
    // The stage resizing is the window's doing and is followed at once; the slot alone changing is the header filling, which the bar travels to.
    const watch = new ResizeObserver((entries) => measure(entries.some((entry) => entry.target === stage)));
    watch.observe(stage);
    watch.observe(space);
    return () => watch.disconnect();
  }, []);
  // The header's parts arriving or going can move the slot without resizing it.
  useLayoutEffect(() => {
    const stage = root.current;
    const space = slotEl.current;
    if (stage !== null && space !== null) {
      const box = stage.getBoundingClientRect();
      const at = space.getBoundingClientRect();
      const next = { left: Math.round(at.left - box.left), top: Math.round(at.top - box.top), width: Math.round(at.width) };
      setDock((held) => (held.left === next.left && held.top === next.top && held.width === next.width ? held : next));
    }
  });

  const lift = useCallback((next: boolean) => {
    setLifted((held) => {
      if (held !== next) {
        setStill(false);
      }
      return next;
    });
  }, []);
  const heroWidth = Math.max(220, Math.min(HERO.width, size.width - HERO.margin * 2));
  const heroTop = Math.round(lifted ? size.height * HERO.lifted : size.height * HERO.rest - HERO.height / 2);
  const frame = fresh ? { left: Math.round((size.width - heroWidth) / 2), top: heroTop, width: heroWidth, height: HERO.height } : { left: dock.left, top: dock.top, width: dock.width, height: 36 };
  const wall = wallBox(size.width, size.height);

  const setHold = useCallback((next: HeadHold | null) => setHoldState((held) => (held?.hidden === next?.hidden ? held : next)), []);
  const full = useSyncExternalStore(subscribeFullscreen, getTabFullscreen);
  const stage = useMemo<Stage>(
    () => ({
      left,
      right,
      under,
      display,
      head: () => headEl.current,
      host,
      setBlocked,
      setLoading,
      setLoaded,
      setHold,
      focusBar: () => bar.current?.focus(),
      onArrived: (listener) => {
        arrived.current.add(listener);
        return () => void arrived.current.delete(listener);
      },
      arriving: () => arriving.current,
    }),
    [left, right, under, display, setHold],
  );

  return (
    <StageContext.Provider value={stage}>
      <div ref={root} className="cmd-stage" data-kind={tab === null ? "blank" : tab.kind} data-arrive={arrive ? "" : undefined} data-blank-page={fresh ? "" : undefined} style={fresh ? ({ "--cmd-under": `${Math.max(0, size.height - frame.top - frame.height)}px` } as CSSProperties) : undefined}>
        <div className="cmd-wall" aria-hidden>
          {size.width === 0 ? null : (
            <>
              <img src={leavesLight} alt="" draggable={false} data-scheme="light" style={wall} />
              <img src={leavesDark} alt="" draggable={false} data-scheme="dark" style={wall} />
            </>
          )}
        </div>
        <div
          ref={headEl}
          className="cmd-headwrap web-bar"
          hidden={hold?.hidden === true}
        >
          <header className="cmd-head" data-web-toolbar="">
            <div ref={setLeft} className="cmd-side" />
            <div ref={slotEl} className="cmd-slot" />
            <div ref={setRight} className="cmd-side" data-end="" />
            {/* The header's X is Hide, the same for every kind of tab. */}
            {tab === null ? null : <IconButton icon="close" label="Hide tab" shortcut={hideChord(whole ?? tab)} iconSize={16} className="flex-none" onClick={() => leaveTab(whole ?? tab, tree, true)} />}
            {/* The way back from full screen is the same button at the end of every tab's header, there only while the sidebars are away. */}
            {full ? <IconButton icon="restore" label="Exit full screen" shortcut="mod+shift+f" iconSize={16} className="flex-none" onClick={() => sendFullscreen({ type: "exit" })} /> : null}
          </header>
          <CommandBar key={id} ref={bar} tab={tab} id={id} workspace={workspace} after={after} tree={tree} place={fresh ? "hero" : "dock"} frame={frame} still={still || size.width === 0} blocked={blocked} mark={fresh ? null : mark} loading={!fresh && loading} loaded={loaded} host={host} display={setDisplay} onLift={lift} />
          <div ref={setUnder} />
        </div>
        <div className="cmd-content">{children}</div>
      </div>
    </StageContext.Provider>
  );
}
