/**
 * How a drag looks (see `drag.ts` for how it behaves; the styles are `theme/drag.css`). Only the name comes away, beside the pointer, with a leaf; the row it
 * came from goes faint. Where it would land in a list the rows part and a leaf and stem sit in the gap; a target that would take it whole gets the leaf that
 * marks a menu's row, which unfurls while a closed target is about to open; over a target that refuses it the leaf wilts and the name goes faint. Released, the
 * name glides to where the thing now is and the leaf stays a moment; refused, it glides home; cancelled, it fades where it is.
 *
 * Everything here is drawn outside React, in two elements of the body, and marks targets with `data-drop-*` attributes React does not own, so a drag re-renders nothing as the pointer moves.
 */

import type { Carried, Landing, Verdict } from "./drag";

const LEAF = '<svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3C10 4 4 10.5 4 20c9.5 0 16-5.5 17-17z" fill="currentColor"/></svg>';
/** How tall the gap a landing opens is, in px (`--drag-gap` in drag.css). */
const GAP_PX = 10;
/** How far before a placeholder row's words the landing mark that replaces them starts, in px: where a row's own mark would be. */
const FILL_INSET_PX = 12;
/** How long the name takes to glide to where it landed, and home when refused, in ms. */
const LAND_MS = 300;
const BACK_MS = 380;
/** How long a cancelled name takes to fade, in ms (`--cmd-fade`). */
const FADE_MS = 140;
/** How long the leaf stays beside what landed, in ms. */
const STAY_MS = 1500;
/** How long a gap takes to close, in ms (`--cmd-move`, and a frame). */
const CLOSE_MS = 280;
/** How many frames a landing waits for the thing to be drawn where it went. */
const FIND_FRAMES = 24;

/** Whether motion is reduced: nothing glides or unfurls, things are where they end at once. */
export function prefersStill(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** What `drag.ts` asks of a drag's drawing. */
export type Look = {
  /** The pointer moved. */
  move: (x: number, y: number) => void;
  /** The target under the pointer changed: mark it for what it would do, or clear the marks. */
  aim: (target: { holder: HTMLElement; verdict: Verdict } | null) => void;
  /** The target sprang open. */
  sprung: () => void;
  /** Once a frame: the marks follow their target as it scrolls and the rows part. */
  track: () => void;
  /** Whether the point is in the gap the landing opened. */
  inGap: (x: number, y: number) => boolean;
  /** Released on a target that took it. */
  land: (landing: Landing) => void;
  /** Released where nothing takes it: the name goes home. */
  back: () => void;
  /** Cancelled: the name fades where it is. */
  fade: () => void;
};

const el = (className: string, html = ""): HTMLElement => {
  const node = document.createElement("div");
  node.className = className;
  node.innerHTML = html;
  return node;
};

const ease = (t: number) => 1 - (1 - t) ** 3;

/** Moves something from where it is to a place that may itself be moving, over `ms`; `to` is read every frame. */
function glide(ms: number, to: () => { x: number; y: number } | null, from: { x: number; y: number }, step: (x: number, y: number, t: number) => void, done: () => void): void {
  const started = performance.now();
  const frame = (now: number) => {
    const t = ms <= 0 ? 1 : Math.min(1, (now - started) / ms);
    const target = to();
    if (target === null) {
      done();
      return;
    }
    const k = ease(t);
    step(from.x + (target.x - from.x) * k, from.y + (target.y - from.y) * k, t);
    if (t < 1) {
      requestAnimationFrame(frame);
    } else {
      done();
    }
  };
  requestAnimationFrame(frame);
}

/**
 * Where a leaf sits on a target: just before a row's own content (in the margin of a row that starts at its edge, inside the padding of one that is inset or
 * indented, so it never lands on a divider beside the list), or in the top corner of a box too tall to be a row.
 */
function leafPlace(target: Element): { x: number; y: number } {
  const box = target.getBoundingClientRect();
  if (box.height > 48) {
    return { x: box.left + 7, y: box.top + 9 };
  }
  const inset = parseFloat(getComputedStyle(target).paddingLeft) || 0;
  return { x: box.left + Math.max(-4, inset - 16), y: box.top + box.height / 2 - 5.5 };
}

/** Leaves a leaf beside what landed for a moment, following it as the list settles, then lets it go. */
function stay(dest: Element): void {
  const layer = el("drag-layer");
  const leaf = el("drag-leaf drag-stay", LEAF);
  layer.append(leaf);
  document.body.append(layer);
  dest.setAttribute("data-landed", "");
  const until = performance.now() + STAY_MS;
  const frame = (now: number) => {
    if (now >= until || !dest.isConnected) {
      layer.remove();
      dest.removeAttribute("data-landed");
      return;
    }
    const at = leafPlace(dest);
    leaf.style.transform = `translate(${at.x}px, ${at.y}px)`;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** Draws a drag of `carried` out of `source`. With no `carry` nothing follows the pointer (the system draws its own files); with no `shield` the pointer still reaches what is under it (a native drag needs its events). */
export function createLook(carried: Carried, source: HTMLElement | null, options: { carry: boolean; shield: boolean }): Look {
  const still = prefersStill();
  const key = `${carried.kind}:${carried.id}`;
  const body = document.body;
  const layer = el("drag-layer");
  const marker = el("drag-marker", `<span class="drag-leaf">${LEAF}</span><i></i>`);
  const leaf = el("drag-leaf drag-target", LEAF);
  const shield = options.shield ? el("drag-shield") : null;
  let carry: HTMLElement | null = null;
  let at = { x: 0, y: 0 };
  let aimed: { holder: HTMLElement; verdict: Verdict; gap: HTMLElement | null } | null = null;
  let gap: { left: number; right: number; top: number; bottom: number } | null = null;

  const sources = () => [...new Set([...(source?.isConnected === true ? [source] : []), ...document.querySelectorAll<HTMLElement>(`[data-drag="${CSS.escape(key)}"]`)])];
  const lift = (on: boolean) => sources().forEach((one) => (on ? one.setAttribute("data-lifted", "") : one.removeAttribute("data-lifted")));

  if (options.carry) {
    carry = el("drag-carry", `<div class="drag-carry__body"><span class="drag-leaf">${LEAF}</span><span class="drag-carry__label"></span></div>`);
    carry.dataset.kind = carried.kind;
    // Released over a page, the words are still drawn while they glide: the page view stays down until they are off it (shared/desktop/layers.ts).
    carry.setAttribute("data-page-cover", "");
    carry.dataset.state = "home";
    carry.querySelector(".drag-carry__label")!.textContent = carried.label;
    const mark = source?.querySelector("[data-drag-mark]");
    if (mark !== null && mark !== undefined) {
      const copy = mark.cloneNode(true) as HTMLElement;
      copy.classList.add("drag-carry__mark");
      carry.querySelector(".drag-carry__label")!.before(copy);
    }
    const words = source?.querySelector("[data-drag-label]") ?? source;
    if (words !== null && words !== undefined) {
      carry.style.fontSize = getComputedStyle(words).fontSize;
    }
  }
  body.setAttribute("data-dragging", carried.kind);
  if (shield !== null) {
    // The shield keeps hover, tooltips and text selection out of a drag, and takes the wheel for whatever scrolls under the pointer.
    shield.addEventListener("wheel", (event) => {
      for (const node of document.elementsFromPoint(event.clientX, event.clientY)) {
        for (let one: Element | null = node; one !== null && one !== body; one = one.parentElement) {
          if (one !== shield && one.scrollHeight > one.clientHeight && /auto|scroll/.test(getComputedStyle(one).overflowY)) {
            one.scrollTop += event.deltaY;
            return;
          }
        }
      }
    }, { passive: true });
    body.append(shield);
  }
  body.append(layer);
  if (carry !== null) {
    body.append(carry);
  }
  lift(true);

  const place = (x: number, y: number) => {
    at = { x, y };
    if (carry !== null) {
      carry.style.transform = `translate(${x}px, ${y}px)`;
    }
  };
  const unmark = (settle: boolean) => {
    if (aimed === null) {
      return;
    }
    const { holder, gap: parted } = aimed;
    for (const one of [holder, parted]) {
      if (one === null) {
        continue;
      }
      if (settle) {
        // Released: the gap closes on the frame the thing is drawn in it, so the rows do not close and part again.
        one.setAttribute("data-drop-settle", "");
        requestAnimationFrame(() => requestAnimationFrame(() => one.removeAttribute("data-drop-settle")));
      }
      for (const name of ["data-drop-hot", "data-drop-refuse", "data-drop-spring", "data-drop-here"]) {
        one.removeAttribute(name);
      }
      if (settle || still) {
        one.removeAttribute("data-drop-gap");
      } else if (one.hasAttribute("data-drop-gap")) {
        // The gap closes on the same motion it opened with: `none` keeps the transition for as long as that takes.
        one.setAttribute("data-drop-gap", "none");
        window.setTimeout(() => one.getAttribute("data-drop-gap") === "none" && one.removeAttribute("data-drop-gap"), CLOSE_MS);
      }
    }
    aimed = null;
    gap = null;
    marker.remove();
    leaf.remove();
  };
  const end = () => {
    layer.remove();
    shield?.remove();
    body.removeAttribute("data-dragging");
  };
  /** Where the carried name sits when its mark (or its words) are over those of `dest`. */
  const over = (dest: Element): { x: number; y: number } => {
    const box = dest.getBoundingClientRect();
    if (carry === null) {
      return { x: box.left, y: box.top };
    }
    const own = carry.getBoundingClientRect();
    const part = (root: Element, selectors: string[]) => selectors.map((selector) => root.querySelector(selector)).find((one) => one !== null && one !== undefined) ?? null;
    const theirs = part(dest, ["[data-drag-mark]", "[data-drag-label]"]);
    const mine = part(carry, theirs?.hasAttribute("data-drag-mark") === true ? [".drag-carry__mark", ".drag-carry__label"] : [".drag-carry__label"]);
    const inset = mine === null ? 0 : mine.getBoundingClientRect().left - own.left;
    return { x: (theirs?.getBoundingClientRect().left ?? box.left + 8) - inset, y: box.top + (box.height - own.height) / 2 };
  };
  const drop = () => {
    carry?.remove();
    carry = null;
  };

  return {
    move: (x, y) => {
      const width = carry?.offsetWidth ?? 0;
      const first = carry !== null && carry.style.transform === "";
      if (first) {
        // It starts beside the pointer: the first placing is not a move to follow.
        carry!.style.transition = "none";
      }
      place(Math.max(4, Math.min(x + 4, window.innerWidth - width - 6)), Math.min(y + 9, window.innerHeight - (carry?.offsetHeight ?? 0) - 4));
      if (first) {
        void carry!.offsetWidth;
        carry!.style.transition = "";
      }
    },
    aim: (target) => {
      unmark(false);
      if (carry !== null) {
        carry.dataset.state = target?.verdict.type ?? "home";
      }
      if (target === null) {
        return;
      }
      const { holder, verdict } = target;
      aimed = { holder, verdict, gap: null };
      if (verdict.type === "insert" && holder.hasAttribute("data-drop-fill")) {
        // A row that only says its folder is empty: the landing takes its place, so nothing parts and its words step aside.
        holder.setAttribute("data-drop-here", "");
        aimed.gap = holder;
        layer.append(marker);
      } else if (verdict.type === "insert") {
        const parted = verdict.inside === true ? holder : (holder.closest<HTMLElement>("[data-drop-frame]") ?? holder);
        parted.setAttribute("data-drop-gap", verdict.inside === true ? (verdict.edge === "before" ? "start" : "end") : verdict.edge);
        aimed.gap = parted;
        layer.append(marker);
      } else if (verdict.type === "into") {
        holder.setAttribute("data-drop-hot", "");
        if (verdict.spring !== undefined) {
          holder.setAttribute("data-drop-spring", "");
          leaf.setAttribute("data-spring", "");
        } else {
          leaf.removeAttribute("data-spring");
        }
        layer.append(leaf);
      } else {
        holder.setAttribute("data-drop-refuse", "");
      }
    },
    sprung: () => {
      aimed?.holder.removeAttribute("data-drop-spring");
      leaf.removeAttribute("data-spring");
    },
    track: () => {
      if (aimed === null) {
        return;
      }
      const { holder, verdict, gap: parted } = aimed;
      const box = holder.getBoundingClientRect();
      if (verdict.type === "insert" && holder.hasAttribute("data-drop-here")) {
        const left = box.left + (parseFloat(getComputedStyle(holder).paddingLeft) || 0) - FILL_INSET_PX;
        gap = { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
        marker.style.transform = `translate(${left}px, ${box.top + box.height / 2}px)`;
        marker.style.width = `${box.right - left}px`;
      } else if (verdict.type === "insert" && parted !== null) {
        const style = getComputedStyle(parted);
        const frame = parted.getBoundingClientRect();
        const px = (value: string) => parseFloat(value) || 0;
        const middle =
          verdict.inside === true
            ? verdict.edge === "before"
              ? frame.top + px(style.paddingTop) - GAP_PX / 2
              : frame.bottom - px(style.paddingBottom) + GAP_PX / 2
            : verdict.edge === "before"
              ? frame.top - px(style.marginTop) / 2
              : frame.bottom + px(style.marginBottom) / 2;
        gap = { left: box.left, right: box.right, top: middle - GAP_PX / 2 - 1, bottom: middle + GAP_PX / 2 + 1 };
        marker.style.transform = `translate(${box.left}px, ${middle}px)`;
        marker.style.width = `${box.width}px`;
      } else if (verdict.type === "into") {
        const to = leafPlace(holder);
        leaf.style.transform = `translate(${to.x}px, ${to.y}px)`;
      }
    },
    inGap: (x, y) => gap !== null && x >= gap.left && x <= gap.right && y >= gap.top && y <= gap.bottom,
    land: (landing) => {
      unmark(true);
      end();
      // The rows it was lifted from, as they stand before the write is drawn: one that is drawn anew where it landed (a tab moved to another tier or folder)
      // leaves its old row behind, on its way out, under the same mark.
      const old = sources();
      const find = () => {
        if (typeof landing.at !== "string") {
          return landing.at();
        }
        const found = [...document.querySelectorAll(landing.at)];
        return found.find((one) => !old.includes(one as HTMLElement)) ?? found[0] ?? null;
      };
      let tries = 0;
      const look = () => {
        const dest = find();
        if (dest === null && (tries += 1) < FIND_FRAMES) {
          requestAnimationFrame(look);
          return;
        }
        // A row left behind stays faint for as long as the list takes to let it go; the one it landed on is shown when the words arrive.
        const redrawn = dest !== null && dest.getAttribute("data-drag") === key;
        old.filter((one) => one === dest || !redrawn).forEach((one) => one.removeAttribute("data-lifted"));
        // Whatever of them is still there once the words have landed was not on its way out after all.
        window.setTimeout(() => old.forEach((one) => one.removeAttribute("data-lifted")), LAND_MS);
        if (dest === null) {
          carry?.setAttribute("data-state", "gone");
          window.setTimeout(drop, FADE_MS);
          return;
        }
        if (carry === null) {
          stay(dest);
          return;
        }
        const whole = landing.whole === true;
        const moving = carry;
        moving.dataset.state = "land";
        moving.style.transition = "none";
        if (whole) {
          dest.setAttribute("data-arriving", "");
        }
        const inner = moving.firstElementChild as HTMLElement;
        glide(
          still ? 0 : LAND_MS,
          () => {
            if (!dest.isConnected) {
              return null;
            }
            if (whole) {
              return over(dest);
            }
            const box = dest.getBoundingClientRect();
            return { x: box.left + Math.min(box.width / 2, 120) - moving.offsetWidth / 2, y: box.top + (box.height - moving.offsetHeight) / 2 };
          },
          at,
          (x, y, t) => {
            moving.style.transform = `translate(${x}px, ${y}px)`;
            if (!whole) {
              // Taken in: the name closes into the target over the last of its way.
              const k = Math.max(0, (t - 0.55) / 0.45);
              inner.style.opacity = String(1 - k);
              inner.style.transform = `scale(${1 - 0.45 * k})`;
            }
          },
          () => {
            drop();
            // Shown on the frame the carried words go: the row's own opacity transition must not fade it in after them.
            dest.setAttribute("data-arrived", "");
            dest.removeAttribute("data-arriving");
            requestAnimationFrame(() => requestAnimationFrame(() => dest.removeAttribute("data-arrived")));
            if (dest.isConnected) {
              stay(dest);
            }
          },
        );
      };
      // Two frames: the write is shown by then, so the thing is where it went.
      requestAnimationFrame(() => requestAnimationFrame(look));
    },
    back: () => {
      unmark(false);
      end();
      const home = sources()[0];
      if (carry === null || home === undefined || still) {
        lift(false);
        drop();
        return;
      }
      const moving = carry;
      moving.dataset.state = "back";
      moving.style.transition = "none";
      glide(BACK_MS, () => (home.isConnected ? over(home) : null), at, (x, y) => (moving.style.transform = `translate(${x}px, ${y}px)`), () => {
        lift(false);
        drop();
      });
    },
    fade: () => {
      unmark(false);
      end();
      lift(false);
      sources().forEach((one) => {
        one.setAttribute("data-returning", "");
        window.setTimeout(() => one.removeAttribute("data-returning"), FADE_MS + 60);
      });
      carry?.setAttribute("data-state", "gone");
      window.setTimeout(drop, still ? 0 : FADE_MS);
    },
  };
}
