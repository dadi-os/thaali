import type { ReactNode } from "react";
import { getDragState, subscribeDrag } from "./drag";

/** How long the pointer rests on a target before its tooltip shows. */
export const TOOLTIP_DELAY_MS = 520;
/** How soon the next tooltip shows while one is open or has just closed (moving along a toolbar). */
export const TOOLTIP_WARM_MS = 100;
/** How long after a tooltip closes the next one still shows warm. */
export const TOOLTIP_WARM_WINDOW_MS = 300;

/** The timers a {@link TooltipController} runs on; the window's in the app, a fake clock in tests. */
export type TooltipClock = {
  now: () => number;
  set: (run: () => void, ms: number) => number;
  clear: (id: number) => void;
};

/**
 * The one state machine behind every tooltip. One timer at a time; a tooltip shows only if the pointer is still on its
 * target when the delay ends; leaving, a press (single or double), scrolling, Escape or the window losing focus close it
 * and cancel any pending one; a pressed target stays quiet until the pointer leaves it and comes back. Keyboard focus
 * shows a tooltip at once, but only focus-visible focus (the host decides). The first tooltip waits {@link TOOLTIP_DELAY_MS};
 * the next one within {@link TOOLTIP_WARM_WINDOW_MS} of the last waits only {@link TOOLTIP_WARM_MS}.
 */
export class TooltipController<Target = Element> {
  /** The target whose tooltip is showing, or null. */
  shown: Target | null = null;
  private hovered: Target | null = null;
  private pending: { target: Target; timer: number } | null = null;
  private suppressed: Target | null = null;
  private closedAt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly clock: TooltipClock,
    private readonly onChange: (shown: Target | null) => void,
  ) {}

  /** The pointer arrived on `target`. */
  enter(target: Target): void {
    this.hovered = target;
    if (target === this.suppressed || target === this.shown || this.pending?.target === target) {
      return;
    }
    const warm = this.shown !== null || this.clock.now() - this.closedAt <= TOOLTIP_WARM_WINDOW_MS;
    this.cancel();
    const timer = this.clock.set(() => {
      this.pending = null;
      if (this.hovered === target) {
        this.open(target);
      }
    }, warm ? TOOLTIP_WARM_MS : TOOLTIP_DELAY_MS);
    this.pending = { target, timer };
  }

  /** The pointer left `target` (for something that is not inside it). */
  leave(target: Target): void {
    if (this.hovered === target) {
      this.hovered = null;
    }
    if (this.suppressed === target) {
      this.suppressed = null;
    }
    if (this.pending?.target === target) {
      this.cancel();
    }
    if (this.shown === target) {
      this.close();
    }
  }

  /** A press on `target` (null for anywhere else). A target whose tooltip answers the click (Copied) passes `stay`: it shows at once and stays. */
  press(target: Target | null, stay = false): void {
    if (stay && target !== null) {
      this.cancel();
      this.suppressed = null;
      this.open(target);
      return;
    }
    this.cancel();
    this.close();
    this.suppressed = target ?? this.hovered;
  }

  /** Keyboard focus reached `target` and shows its tooltip at once. */
  focus(target: Target): void {
    this.cancel();
    this.open(target);
  }

  /** Focus left `target`. */
  blur(target: Target): void {
    if (this.shown === target && this.hovered !== target) {
      this.close();
    }
  }

  /** Escape: like {@link dismiss}, and the target under the pointer stays quiet until the pointer leaves it, so moving across its children does not bring the tooltip back. */
  escape(): void {
    const under = this.shown ?? this.pending?.target ?? this.hovered;
    this.dismiss();
    this.suppressed = under;
  }

  /** Scrolling, Escape or the window losing focus: nothing shows and nothing is pending. */
  dismiss(): void {
    this.cancel();
    this.close();
  }

  private cancel(): void {
    if (this.pending !== null) {
      this.clock.clear(this.pending.timer);
      this.pending = null;
    }
  }

  private open(target: Target): void {
    if (this.shown !== target) {
      this.shown = target;
      this.onChange(target);
    }
  }

  private close(): void {
    if (this.shown !== null) {
      this.shown = null;
      this.closedAt = this.clock.now();
      this.onChange(null);
    }
  }
}

/** Rich tooltip contents by id, registered by `Tooltip` for its trigger (`data-tip-id`); plain ones read the trigger's `data-tip`. */
const contents = new Map<string, ReactNode>();
let shown: Element | null = null;
let version = 0;
const listeners = new Set<() => void>();

function emit(): void {
  version++;
  for (const listener of listeners) {
    listener();
  }
}

/** Set the rich content of the tooltip with this id (null removes it); a showing tooltip follows the change. */
export function setTooltipContent(id: string, content: ReactNode | null): void {
  if (content === null) {
    contents.delete(id);
  } else {
    contents.set(id, content);
  }
  if (shown?.getAttribute("data-tip-id") === id) {
    emit();
  }
}

/** What a tooltip target says: its registered rich content, or its `data-tip` text. */
export function tooltipContent(target: Element): ReactNode | null {
  const id = target.getAttribute("data-tip-id");
  return id !== null ? (contents.get(id) ?? null) : target.getAttribute("data-tip");
}

/** The target whose tooltip shows and a counter that moves on every change, for `useSyncExternalStore`. */
export function getTooltip(): { target: Element | null; version: number } {
  return snapshot;
}
let snapshot: { target: Element | null; version: number } = { target: null, version: 0 };

/** Listen for the showing tooltip changing; returns the unsubscribe function. */
export function subscribeTooltip(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

listeners.add(() => {
  snapshot = { target: shown, version };
});

/** The nearest tooltip target at or above `node`. */
function targetOf(node: EventTarget | null): Element | null {
  return node instanceof Element ? node.closest("[data-tip], [data-tip-id]") : null;
}

/** Whether a tooltip would only repeat text the target already shows in full (a label that is not cut). */
function redundant(target: Element): boolean {
  const tip = target.getAttribute("data-tip");
  if (tip === null || target.textContent?.trim() !== tip.trim() || !(target instanceof HTMLElement)) {
    return false;
  }
  return target.scrollWidth <= target.clientWidth + 1 && target.scrollHeight <= target.clientHeight + 1;
}

/** Move a native `title` to `data-tip`, so the system never draws its own tooltip (WebKit's can show late, after the pointer has gone). */
function adopt(el: Element): void {
  const title = el.getAttribute("title");
  if (title === null || el instanceof SVGTitleElement) {
    return;
  }
  el.removeAttribute("title");
  if (title.trim() !== "") {
    el.setAttribute("data-tip", title);
  } else {
    el.removeAttribute("data-tip");
  }
}

/**
 * Take over every hover hint in the window: a native `title` becomes the target's `data-tip` the moment it is set, and
 * one {@link TooltipController} decides when the single tooltip shows, which the host in shared/overlay draws. Touch
 * never shows tooltips; keyboard focus shows one only when it is focus-visible and a key moved it there. Returns the function that stops it.
 */
export function installTooltips(): () => void {
  const controller = new TooltipController<Element>(
    { now: () => performance.now(), set: (run, ms) => window.setTimeout(run, ms), clear: (id) => window.clearTimeout(id) },
    (target) => {
      shown = target;
      emit();
    },
  );
  document.querySelectorAll("[title]").forEach(adopt);
  const observer = new MutationObserver((records) => {
    // A target removed or replaced while its tooltip shows never sends pointerout; the tooltip goes with it.
    if (controller.shown !== null && !controller.shown.isConnected) {
      controller.dismiss();
    }
    for (const record of records) {
      if (record.type === "attributes" && record.target instanceof Element) {
        adopt(record.target);
      }
      for (const node of record.addedNodes) {
        if (node instanceof Element) {
          adopt(node);
          node.querySelectorAll("[title]").forEach(adopt);
        }
      }
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["title"] });

  // A drag says nothing, and neither does the row the thing landed on (it is under the pointer the moment it arrives): tooltips come back once the
  // pointer has moved on to another target. `rested` is the target the pointer was on at its first move after the drag (undefined until then).
  let quiet = false;
  let rested: Element | null | undefined;
  const stopDrag = subscribeDrag(() => {
    if (getDragState() !== null) {
      controller.dismiss();
      quiet = true;
      rested = undefined;
    }
  });
  const onMove = (event: PointerEvent): void => {
    if (!quiet || getDragState() !== null || event.buttons !== 0) {
      return;
    }
    const target = targetOf(event.target);
    if (rested === undefined) {
      rested = target;
    }
    if (target !== rested) {
      quiet = false;
      if (target !== null && !redundant(target)) {
        controller.enter(target);
      }
    }
  };
  const onOver = (event: PointerEvent): void => {
    // A button held down is a press or a drag in progress (a row being carried over its neighbours): nothing opens until it is let go.
    if (event.pointerType === "touch" || event.buttons !== 0 || quiet) {
      return;
    }
    const target = targetOf(event.target);
    if (target !== null && !redundant(target)) {
      controller.enter(target);
    }
  };
  const onOut = (event: PointerEvent): void => {
    const from = targetOf(event.target);
    if (from !== null && from !== targetOf(event.relatedTarget)) {
      controller.leave(from);
    }
  };
  const onDown = (event: PointerEvent): void => {
    const target = targetOf(event.target);
    controller.press(target, target?.hasAttribute("data-tip-stay") === true);
  };
  // Focus a key moved (Tab, an arrow in a menu) is the keyboard's; focus a surface gives its first control as it opens is not, and says nothing.
  let keyed = false;
  const onKeyFirst = (): void => {
    keyed = true;
    window.setTimeout(() => (keyed = false), 0);
  };
  const onFocusIn = (event: FocusEvent): void => {
    const target = targetOf(event.target);
    if (keyed && target !== null && event.target instanceof Element && event.target.matches(":focus-visible") && !redundant(target)) {
      controller.focus(target);
    }
  };
  const onFocusOut = (event: FocusEvent): void => {
    const target = targetOf(event.target);
    if (target !== null) {
      controller.blur(target);
    }
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      controller.escape();
    }
  };
  const dismiss = (): void => controller.dismiss();

  document.addEventListener("pointerover", onOver);
  document.addEventListener("pointermove", onMove);
  document.addEventListener("pointerout", onOut);
  document.addEventListener("pointerdown", onDown, true);
  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("keydown", onKeyFirst, true);
  document.addEventListener("scroll", dismiss, { capture: true, passive: true });
  document.addEventListener("wheel", dismiss, { passive: true });
  window.addEventListener("blur", dismiss);
  return () => {
    observer.disconnect();
    controller.dismiss();
    stopDrag();
    document.removeEventListener("pointerover", onOver);
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerout", onOut);
    document.removeEventListener("pointerdown", onDown, true);
    document.removeEventListener("focusin", onFocusIn);
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("keydown", onKeyDown);
    document.removeEventListener("keydown", onKeyFirst, true);
    document.removeEventListener("scroll", dismiss, true);
    document.removeEventListener("wheel", dismiss);
    window.removeEventListener("blur", dismiss);
  };
}
