/**
 * The one drag of the app. Every draggable thing (a sidebar tab, folder or workspace, a file row, a search or bar result, an editor selection, files from the
 * operating system, a Someday card, a vault item) is carried by this engine and drawn by `dragLook.ts`, so they all move, land, refuse and cancel the same way.
 *
 * A source starts it with {@link pressDrag} on `onPointerDown` (or {@link carryNative} from a native `dragstart`); files dragged in from the operating system start
 * it themselves. A target is any element with a `data-drop` key that a registered {@link DropZone} answers for: the zone says what releasing there would do
 * ({@link Verdict}) and does it on release. A drag has no explanatory words: the carried name beside the pointer, a leaf and stem in the gap it would land in, a
 * leaf on the target that would take it, a wilted leaf where it is refused.
 *
 * Does not own: what a drop means (each zone) or its keyboard path (each noun's actions).
 */

import { useSyncExternalStore } from "react";
import { createLook, prefersStill, type Look } from "./dragLook";

/** How far the pointer moves, in px, before a press becomes a drag. */
export const DRAG_PX = 5;
/** How long a carried thing rests on a target that opens (a closed folder, another workspace, an agent) before it does, in ms. */
export const SPRING_MS = 650;
/** How close to an edge of a scrolling region a drag must be, in px, before the region scrolls under it. */
const EDGE_PX = 40;
/** The fastest an edge scrolls, in px per frame. */
const EDGE_STEP_PX = 14;

/** What a carried thing is as a link: its name, and the Markdown a composer inserts. */
export type LinkPayload = { label: string; markdown: string };

/** What is being carried. `kind` and `id` name it to the zones; `link` is what it is to a composer or an agent, when it can be linked at all. */
export type Carried = {
  kind: string;
  id: string;
  label: string;
  link?: LinkPayload;
  /** The files of a drag from the operating system, known only as it is released. */
  files?: readonly File[];
  /** Whatever else its own zones need (a file's path, a tab's workspace). */
  data?: unknown;
};

/** Which side of a target the pointer is on. */
export type DropEdge = "before" | "after";

/** Where over a target the pointer is: the half it is in, and how far across and down it is as fractions of the target. */
export type DropAt = { edge: DropEdge; fx: number; fy: number; element: HTMLElement };

/**
 * What releasing over a target would do. `insert` lands the thing in the gap on one `edge` of the target (`inside` a container: at its start or end), or of
 * the target whose `data-drop` key is `on` when it lands somewhere other than under the pointer; `into` hands it to the target as a whole (or to the one named
 * by `on`: a row inside a folder stands for the folder), which may `spring` open first when the thing rests on it; `refuse` is a target that is this drag's business and will not take it.
 */
export type Verdict =
  | { type: "insert"; edge: DropEdge; inside?: boolean; on?: string }
  | { type: "into"; spring?: () => void; on?: string }
  | { type: "refuse" };

/** Where the thing is once dropped, for the carried words to glide to: an element or its selector, and whether the thing itself is drawn there (`whole`) or was taken in by it. */
export type Landing = { at: string | (() => Element | null); whole?: boolean };

/** A set of targets: what its `data-drop` keys take, and what a release does. `plan` answers null for a key or a carried thing that is none of its business. */
export type DropZone = {
  /** What releasing here would do; null when the target is no business of this zone (an outer target may take the thing), `"stay"` when it is and releasing changes nothing (the thing is already there). */
  plan: (carried: Carried, key: string, at: DropAt) => Verdict | "stay" | null;
  /** Carries out a release the plan allowed. Optimistic: the change shows at once and is recorded for Cmd-Z by whoever writes it. */
  drop: (carried: Carried, key: string, verdict: Exclude<Verdict, { type: "refuse" }>, at: DropAt) => Landing | void;
};

/** The drag under way, as React reads it: what is carried, the key of the target under it and what that target would do. It changes only when the target does, never per pointer move. */
export type DragState = { carried: Carried; over: string | null; verdict: Verdict["type"] | null };

type Plan = { zone: DropZone; key: string; holder: HTMLElement; verdict: Verdict; at: DropAt; id: string };
type Active = {
  carried: Carried;
  /** A drag the operating system draws (its files): nothing is carried on screen and the page is not covered. */
  foreign: boolean;
  native: boolean;
  x: number;
  y: number;
  plan: Plan | null;
  look: Look;
  frame: number;
  spring: number;
  sprung: string | null;
};

const zones = new Set<DropZone>();
let active: Active | null = null;
let state: DragState | null = null;
const watchers = new Set<() => void>();
let stopPress: (() => void) | null = null;

function publish(next: DragState | null): void {
  state = next;
  watchers.forEach((watch) => watch());
}

/** Registers a zone for as long as its surface is on screen; returns the function that removes it. */
export function registerDropZone(zone: DropZone): () => void {
  zones.add(zone);
  return () => void zones.delete(zone);
}

/** The drag under way, or null. */
export function getDragState(): DragState | null {
  return state;
}

/** Listens for the drag starting, changing target or ending; returns the unsubscribe function. */
export function subscribeDrag(watch: () => void): () => void {
  watchers.add(watch);
  return () => void watchers.delete(watch);
}

/** The drag under way, or null; re-renders when it starts, changes target or ends. */
export function useDragState(): DragState | null {
  return useSyncExternalStore(subscribeDrag, getDragState, getDragState);
}

/** The `data-drag` value of a source: what marks the row a carried thing came from, and where it is found again once it lands. */
export const dragKey = (carried: Pick<Carried, "kind" | "id">): string => `${carried.kind}:${carried.id}`;

const isOurs = (node: Element) => node.closest(".drag-shield, .drag-layer, .drag-carry") !== null;

function atOf(holder: HTMLElement, x: number, y: number): DropAt {
  const box = holder.getBoundingClientRect();
  const fy = box.height === 0 ? 0 : (y - box.top) / box.height;
  return { edge: fy < 0.5 ? "before" : "after", fx: box.width === 0 ? 0 : (x - box.left) / box.width, fy, element: holder };
}

const idOf = (key: string, verdict: Verdict) => `${key}|${verdict.type}|${verdict.type === "insert" ? `${verdict.edge}${verdict.inside === true ? "i" : ""}${verdict.on ?? ""}` : verdict.type === "into" ? `${verdict.spring !== undefined ? "s" : ""}${verdict.on ?? ""}` : ""}`;

/** The plan for the pointer at `x`, `y`: the innermost target under it that a zone answers for. */
function planAt(drag: Active, x: number, y: number): Plan | null {
  const held = drag.plan;
  // The gap a landing opens belongs to the row it opened beside: a pointer resting in it keeps the plan, so the rows do not chatter.
  if (held !== null && held.verdict.type === "insert" && held.holder.isConnected && drag.look.inGap(x, y)) {
    return held;
  }
  const seen = new Set<Element>();
  for (const node of document.elementsFromPoint(x, y)) {
    if (isOurs(node)) {
      continue;
    }
    for (let holder = node.closest<HTMLElement>("[data-drop]"); holder !== null; holder = holder.parentElement?.closest<HTMLElement>("[data-drop]") ?? null) {
      if (seen.has(holder)) {
        continue;
      }
      seen.add(holder);
      const key = holder.getAttribute("data-drop") ?? "";
      const at = atOf(holder, x, y);
      for (const zone of zones) {
        const verdict = zone.plan(drag.carried, key, at);
        if (verdict === "stay") {
          return null;
        }
        if (verdict !== null) {
          return { zone, key, holder, verdict, at, id: idOf(key, verdict) };
        }
      }
    }
  }
  return null;
}

function apply(drag: Active, plan: Plan | null): void {
  const before = drag.plan;
  drag.plan = plan;
  if (before?.id === plan?.id && before?.holder === plan?.holder) {
    return;
  }
  window.clearTimeout(drag.spring);
  const elsewhere = plan !== null && plan.verdict.type !== "refuse" && plan.verdict.on !== undefined ? document.querySelector<HTMLElement>(`[data-drop="${CSS.escape(plan.verdict.on)}"]`) : null;
  drag.look.aim(plan === null ? null : { holder: elsewhere ?? plan.holder, verdict: plan.verdict });
  if (plan !== null && plan.verdict.type === "into" && plan.verdict.spring !== undefined && drag.sprung !== plan.id) {
    const id = plan.id;
    drag.spring = window.setTimeout(() => {
      const now = active?.plan;
      if (active !== drag || now === null || now === undefined || now.id !== id || now.verdict.type !== "into") {
        return;
      }
      drag.sprung = id;
      now.verdict.spring?.();
      drag.look.sprung();
    }, prefersStill() ? SPRING_MS / 2 : SPRING_MS);
  }
  if (before?.id !== plan?.id) {
    publish({ carried: drag.carried, over: plan?.key ?? null, verdict: plan?.verdict.type ?? null });
  }
}

const scrolls = new WeakMap<Element, { x: boolean; y: boolean }>();
function scrollOf(el: Element): { x: boolean; y: boolean } {
  let held = scrolls.get(el);
  if (held === undefined) {
    const style = getComputedStyle(el);
    held = { x: /auto|scroll/.test(style.overflowX), y: /auto|scroll/.test(style.overflowY) };
    scrolls.set(el, held);
  }
  return held;
}

/** Scrolls whatever scrolling region with targets in it the pointer is near an edge of, along either axis: the innermost one that can still move that way. */
function edgeScroll(x: number, y: number): void {
  let doneX = false;
  let doneY = false;
  for (const node of document.elementsFromPoint(x, y)) {
    if (isOurs(node)) {
      continue;
    }
    for (let el: Element | null = node; el !== null && el !== document.body && !(doneX && doneY); el = el.parentElement) {
      const can = scrollOf(el);
      // Only a region with somewhere to drop is scrolled: an editor or a thread the drag merely passes over keeps its place.
      if ((!can.x && !can.y) || (el.querySelector("[data-drop]") === null && el.closest("[data-drop]") === null)) {
        continue;
      }
      const box = el.getBoundingClientRect();
      const step = (near: number, far: number) => (near < EDGE_PX ? -Math.min(1, (EDGE_PX - near) / EDGE_PX) * EDGE_STEP_PX : far < EDGE_PX ? Math.min(1, (EDGE_PX - far) / EDGE_PX) * EDGE_STEP_PX : 0);
      if (can.y && !doneY && el.scrollHeight > el.clientHeight) {
        const by = step(y - box.top, box.bottom - y);
        const was = el.scrollTop;
        if (by !== 0) {
          el.scrollTop += by;
          doneY = el.scrollTop !== was;
        }
      }
      if (can.x && !doneX && el.scrollWidth > el.clientWidth) {
        const by = step(x - box.left, box.right - x);
        const was = el.scrollLeft;
        if (by !== 0) {
          el.scrollLeft += by;
          doneX = el.scrollLeft !== was;
        }
      }
    }
    if (doneX && doneY) {
      return;
    }
  }
}

function tick(drag: Active): void {
  if (active !== drag) {
    return;
  }
  edgeScroll(drag.x, drag.y);
  apply(drag, planAt(drag, drag.x, drag.y));
  drag.look.track();
  drag.frame = requestAnimationFrame(() => tick(drag));
}

function begin(carried: Carried, source: HTMLElement | null, x: number, y: number, how: { foreign: boolean; native: boolean }): Active {
  const look = createLook(carried, source, { carry: !how.foreign, shield: !how.foreign && !how.native });
  const drag: Active = { carried, foreign: how.foreign, native: how.native, x, y, plan: null, look, frame: 0, spring: 0, sprung: null };
  active = drag;
  look.move(x, y);
  publish({ carried, over: null, verdict: null });
  apply(drag, planAt(drag, x, y));
  look.track();
  drag.frame = requestAnimationFrame(() => tick(drag));
  return drag;
}

function finish(how: "drop" | "esc" | "gone"): void {
  const drag = active;
  if (drag === null) {
    return;
  }
  active = null;
  cancelAnimationFrame(drag.frame);
  window.clearTimeout(drag.spring);
  const plan = how === "drop" ? (planAt(drag, drag.x, drag.y) ?? null) : null;
  if (plan !== null && plan.verdict.type !== "refuse") {
    const landing = plan.zone.drop(drag.carried, plan.key, plan.verdict, plan.at);
    publish(null);
    const whole = plan.verdict.type === "insert";
    drag.look.land(landing ?? { at: whole ? `[data-drag="${CSS.escape(dragKey(drag.carried))}"]` : () => document.querySelector(`[data-drop="${CSS.escape((plan.verdict.type === "into" ? plan.verdict.on : undefined) ?? plan.key)}"]`), whole });
  } else {
    publish(null);
    if (how === "drop") {
      drag.look.back();
    } else {
      drag.look.fade();
    }
  }
}

function swallowClick(): void {
  const swallow = (click: Event) => click.stopPropagation();
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", swallow, true), 0);
}

/**
 * Starts a drag from a press on a row, a card or a result: put it on `onPointerDown`. A press on a control inside the item is the control's (one marked
 * `data-drag-through`, such as a row-wide toggle, lets the press through); a press that never moves stays the item's own click; one that moves carries the
 * thing until it is released, Escape is pressed or the window loses the pointer. The click that ends a drag is swallowed. Every drag needs a keyboard path beside it, declared as an action.
 */
export function pressDrag(event: { button: number; clientX: number; clientY: number; target: EventTarget | null; currentTarget: EventTarget | null }, carried: Carried | (() => Carried)): void {
  const source = event.currentTarget as HTMLElement | null;
  const control = (event.target as Element | null)?.closest?.("button, a, input, textarea, [contenteditable]") ?? null;
  if (event.button !== 0 || active !== null || (control !== null && control !== source && !control.hasAttribute("data-drag-through"))) {
    return;
  }
  stopPress?.();
  const start = { x: event.clientX, y: event.clientY };
  let drag: Active | null = null;
  const move = (e: PointerEvent) => {
    if (drag === null) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_PX) {
        return;
      }
      drag = begin(typeof carried === "function" ? carried() : carried, source, e.clientX, e.clientY, { foreign: false, native: false });
      return;
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.look.move(e.clientX, e.clientY);
  };
  const end = (how: "drop" | "esc") => {
    stopPress?.();
    if (drag === null || active !== drag) {
      return;
    }
    swallowClick();
    finish(how);
  };
  const up = (e: PointerEvent) => {
    if (drag !== null) {
      drag.x = e.clientX;
      drag.y = e.clientY;
    }
    end(e.type === "pointerup" ? "drop" : "esc");
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape" && drag !== null) {
      e.preventDefault();
      e.stopPropagation();
      end("esc");
    }
  };
  const blur = () => end("esc");
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  window.addEventListener("keydown", keys, true);
  window.addEventListener("blur", blur);
  stopPress = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    window.removeEventListener("keydown", keys, true);
    window.removeEventListener("blur", blur);
    stopPress = null;
  };
}

/** The attributes that make an element a source: the mark it is found by and the press that starts its drag. */
export function dragProps(carried: Carried): { "data-drag": string; onPointerDown: (event: React.PointerEvent<HTMLElement>) => void } {
  return { "data-drag": dragKey(carried), onPointerDown: (event) => pressDrag(event, carried) };
}

let blank: HTMLCanvasElement | null = null;

/**
 * Hands a native drag (a selection dragged out of the editor) to the engine: call it from `dragstart`. The system's own picture of the drag is emptied and the
 * engine carries the thing as it carries any other; where no zone takes it the native drag goes on as it would have (text moved inside the editor).
 */
export function carryNative(event: DragEvent, carried: Carried): void {
  if (active !== null || event.dataTransfer === null) {
    return;
  }
  blank ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 });
  event.dataTransfer.setDragImage(blank, 0, 0);
  begin(carried, null, event.clientX, event.clientY, { foreign: false, native: true });
}

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") === true;

/** Installs the native half of the engine: files dragged in from the operating system, and a native drag handed over with {@link carryNative}. Returns the function that removes it. */
export function installDrag(): () => void {
  const over = (event: DragEvent) => {
    if (active === null) {
      if (!hasFiles(event)) {
        return;
      }
      begin({ kind: "files", id: "os", label: "" }, null, event.clientX, event.clientY, { foreign: true, native: true });
    }
    const drag = active!;
    if (!drag.native) {
      return;
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.look.move(event.clientX, event.clientY);
    const plan = planAt(drag, event.clientX, event.clientY);
    apply(drag, plan);
    if (plan !== null && event.dataTransfer !== null) {
      // A target of ours answers the drag, so the system shows its own refusal over one that will not take it and never hands the files to the document.
      event.preventDefault();
      event.dataTransfer.dropEffect = plan.verdict.type === "refuse" ? "none" : drag.foreign ? "copy" : "link";
    }
  };
  const leave = (event: DragEvent) => {
    if (active?.foreign === true && event.relatedTarget === null) {
      finish("gone");
    }
  };
  const drop = (event: DragEvent) => {
    const drag = active;
    if (drag === null || !drag.native) {
      return;
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    const plan = planAt(drag, event.clientX, event.clientY);
    if (plan === null) {
      finish("gone");
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (drag.foreign) {
      drag.carried = { ...drag.carried, files: [...(event.dataTransfer?.files ?? [])] };
    }
    finish("drop");
  };
  const end = () => {
    if (active?.native === true) {
      finish("esc");
    }
  };
  document.addEventListener("dragenter", over, true);
  document.addEventListener("dragover", over, true);
  document.addEventListener("dragleave", leave, true);
  document.addEventListener("drop", drop, true);
  document.addEventListener("dragend", end, true);
  return () => {
    document.removeEventListener("dragenter", over, true);
    document.removeEventListener("dragover", over, true);
    document.removeEventListener("dragleave", leave, true);
    document.removeEventListener("drop", drop, true);
    document.removeEventListener("dragend", end, true);
    finish("gone");
  };
}

/** Ends any drag at once with no drop (tests). */
export function resetDrag(): void {
  stopPress?.();
  finish("gone");
}
