import { browserEngine, type PageRect, type PlacedView } from "../../../shared/desktop/browser";
import { logLine } from "../../../shared/lib/log";

/**
 * Which pages are on screen. A tab's page is shown alone, as it always was (`show`, `open`, `setRect`, `hideAll`), unless the view on show holds several pages at once: a composed tab names its page
 * panes with {@link pageViews.together}, and those are placed in one step each time one of them comes, goes or is covered (`place`), opened beside the others, and moved each in its own rect (`setRects`).
 * Every viewer asks only for its own tab; what reaches the engine is worked out here from all of them, so one pane under a menu goes while the others stay.
 */
let group: ReadonlySet<string> = new Set();
let focusedPane: string | null = null;
/** The page of the view on show that last had the focus while it was one of the view's pages. */
let seated: string | null = null;
let keyboard: string | null = null;
let mode: "alone" | "together" = "alone";
/** The pages whose views have their bottom corners rounded, and by how much. */
const rounded = new Map<string, number>();
/** Whether the engine clips a page's view to rounded corners; unknown until it has been asked once. */
let clips: boolean | null = null;
const clipListeners = new Set<() => void>();
let queued: Promise<void> | null = null;
/** The pages wanted on screen, each where its slot is. Shown alone there is at most one. */
const wanted = new Map<string, PageRect>();
/** Where each slot was last said to be, for a page shown again without a rect. */
const rects = new Map<string, PageRect>();
/** Pages opened to be placed beside others that no placement has named yet: one left alone before that is shown alone. */
const unplaced = new Set<string>();
const measurers = new Set<() => void>();

const shared = (tab: string) => group.size > 1 && group.has(tab);

/** A page coming on screen takes off every page that is not shown together with it. */
function admit(tab: string): void {
  for (const other of [...wanted.keys()]) {
    if (other !== tab && !(shared(tab) && shared(other))) {
      wanted.delete(other);
    }
  }
}

function settle(): Promise<void> {
  const engine = browserEngine();
  const views: PlacedView[] = [...wanted].map(([tab, rect]) => ({ tab, rect }));
  const first = views[0];
  if (first === undefined) {
    if (mode === "together") {
      mode = "alone";
      return engine.hideAll();
    }
    return Promise.resolve();
  }
  if (views.length === 1 && !shared(first.tab)) {
    if (mode === "together" || unplaced.has(first.tab)) {
      // The one page left of several is shown alone again.
      mode = "alone";
      unplaced.clear();
      return engine.show(first.tab, keyboard === first.tab, first.rect);
    }
    return Promise.resolve();
  }
  mode = "together";
  unplaced.clear();
  const focus = keyboard !== null && wanted.has(keyboard) ? keyboard : undefined;
  if (focus !== undefined) {
    keyboard = null;
  }
  return engine.place(views, focus);
}

/** One placement a task, however many panes asked. */
function later(): Promise<void> {
  queued ??= Promise.resolve().then(() => {
    queued = null;
    return settle();
  });
  return queued;
}

export const pageViews = {
  /**
   * Names the pages the view on show holds at once (none, or one, for a tab shown alone) and which of them may take the keyboard: only the pane with the focus does, so a page coming back from under a
   * menu never takes it from the pane being typed in.
   */
  together(tabs: readonly string[], focused: string | null, radius = 0): void {
    const same = tabs.length === group.size && tabs.every((tab) => group.has(tab));
    group = new Set(tabs);
    for (const tab of new Set([...rounded.keys(), ...tabs])) {
      const want = group.has(tab) ? radius : 0;
      if ((rounded.get(tab) ?? 0) !== want) {
        if (want === 0) {
          rounded.delete(tab);
        } else {
          rounded.set(tab, want);
        }
        void browserEngine()
          .round(tab, want)
          .then((clipped) => {
            if (clips !== clipped) {
              clips = clipped;
              clipListeners.forEach((listener) => listener());
            }
          }, (error) => logLine("warn", `page views: ${String(error)}`));
      }
    }
    const seat = focused !== null && group.has(focused) ? focused : null;
    const moved = seat !== null && seat !== seated;
    seated = seat;
    focusedPane = focused;
    // The focus moving to a page's pane takes the keyboard there, once that page is on screen.
    keyboard = moved ? focused : keyboard === focused ? keyboard : null;
    if ((!same || moved) && wanted.size > 0) {
      void later().catch((error) => logLine("warn", `page views: ${String(error)}`));
    }
  },
  /** Lights a tab's page in `rect` and puts it on screen (see `BrowserEngine.open`). */
  open(tab: string, workspace: string, url: string, rect: PageRect, focus: boolean): Promise<void> {
    admit(tab);
    wanted.set(tab, rect);
    rects.set(tab, rect);
    if (!shared(tab)) {
      mode = "alone";
      return browserEngine().open(tab, workspace, url, rect);
    }
    // The placement names the page first, so its opening puts it on screen when that finishes.
    unplaced.add(tab);
    void later().catch((error) => logLine("warn", `page views: ${String(error)}`));
    // A page still opening cannot take the keyboard: it is given once the page is there, if its pane still has the focus.
    return browserEngine()
      .open(tab, workspace, url, rect, true)
      .then(() => {
        if (focus && tab === focusedPane && shared(tab) && wanted.has(tab)) {
          keyboard = tab;
          return later();
        }
        return undefined;
      });
  },
  /** Puts a lit tab's page on screen, in `rect` when given; it takes the keyboard unless `focus` is false. */
  show(tab: string, focus?: boolean, rect?: PageRect): Promise<void> {
    admit(tab);
    const at = rect ?? rects.get(tab);
    if (!shared(tab)) {
      if (at !== undefined) {
        wanted.set(tab, at);
      }
      mode = "alone";
      return browserEngine().show(tab, focus, rect);
    }
    if (at === undefined) {
      return Promise.resolve();
    }
    wanted.set(tab, at);
    rects.set(tab, at);
    if (focus !== false && tab === focusedPane) {
      keyboard = tab;
    }
    return later();
  },
  /** Takes a tab's page off the screen; it keeps running. */
  hide(tab: string): Promise<void> {
    wanted.delete(tab);
    if (mode === "alone") {
      return wanted.size === 0 ? browserEngine().hideAll() : Promise.resolve();
    }
    if (wanted.size === 0) {
      // At once: a page shown alone next must not be taken off by a placement that lands after it.
      mode = "alone";
      return browserEngine().hideAll();
    }
    return later();
  },
  /** The tab's slot moved or was resized. */
  move(tab: string, rect: PageRect): Promise<void> {
    rects.set(tab, rect);
    if (!shared(tab) || mode === "alone") {
      if (wanted.has(tab)) {
        wanted.set(tab, rect);
      }
      return wanted.has(tab) || wanted.size === 0 ? browserEngine().setRect(rect) : Promise.resolve();
    }
    if (!wanted.has(tab)) {
      return Promise.resolve();
    }
    wanted.set(tab, rect);
    return browserEngine().setRects([{ tab, rect }]);
  },
  /** Whether a page's view keeps a pane's rounded corners: false only once the engine has said it cannot clip one, and the pane is then drawn square where its page is. */
  clips: (): boolean => clips !== false,
  /** Tells `listener` when {@link pageViews.clips} changes. */
  onClips(listener: () => void): () => void {
    clipListeners.add(listener);
    return () => clipListeners.delete(listener);
  },
  /** Gives the keyboard to a pane's page, when it is on screen with others. */
  focus(tab: string): void {
    if (shared(tab) && wanted.has(tab)) {
      keyboard = tab;
      void later().catch(() => undefined);
    }
  },
  /** Forgets a slot that is gone. */
  forget(tab: string): void {
    rects.delete(tab);
  },
  /** Hears when slots may have moved without being resized (panes changing places); returns the function that stops listening. */
  onMeasure(listener: () => void): () => void {
    measurers.add(listener);
    return () => void measurers.delete(listener);
  },
  /** Slots may have moved: every viewer measures its own again. */
  measure(): void {
    measurers.forEach((listener) => listener());
  },
  /** For tests: nothing is on screen and nothing is shown together. */
  reset(): void {
    group = new Set();
    focusedPane = null;
    seated = null;
    keyboard = null;
    rounded.clear();
    clips = null;
    mode = "alone";
    queued = null;
    unplaced.clear();
    wanted.clear();
    rects.clear();
  },
};
