import { layeredActive } from "./layered";
import type { IconName } from "../ui/Icon";
import type { ToastModule } from "../../contexts/toasts";
import type { FillState } from "../../features/web/viewer/FillPopover";
import type { NasWebFillItem } from "../../types/nas";
import { isTauriRuntime } from "./runtime";

/** A menu row without its `run`: the overlay draws it and names the row chosen; the window that opened the menu runs it. */
export type OverlayAction = { id: string; label: string; detail?: string; icon?: IconName; shortcut?: string; destructive?: boolean; disabledReason?: string; selected?: boolean; count?: number } | "separator";

/** What an overlay draws. */
export type OverlaySurface =
  | { kind: "menu"; actions: OverlayAction[]; width: number }
  | { kind: "fill"; state: FillState; host: string; now: number }
  | { kind: "permissions"; workspace: string }
  | { kind: "display"; origin: string }
  /** The inline suggestion beside a sign-in field: this site's Chaavi logins. It never takes focus from the page. */
  | { kind: "chip"; items: NasWebFillItem[]; host: string }
  /** The stack of toasts, drawn above a running page. It never takes focus. An empty stack lets the last toast leave before the view is put away. */
  | { kind: "toasts"; toasts: OverlayToast[] }
  /** A question asked in place under the address bar. It takes the keyboard only when it has a line to edit. */
  | { kind: "prompt"; prompt: OverlayPrompt }
  /** Nothing: a view made ahead of its first surface, so that surface opens in a running view. */
  | { kind: "idle" };

/** A prompt as the overlay draws it; its answers stay in the window that asked. */
export type OverlayPrompt = {
  id: number;
  module: ToastModule | null;
  title: string;
  body: string | null;
  actions: { label: string; fill?: boolean }[];
  /** A line to change, as it stands. */
  edit: { value: string; confirmLabel: string; error: string | null } | null;
};

/** A toast as the overlay draws it; the buttons and what they do stay in the window that owns the toast. */
export type OverlayToast = {
  id: number;
  tone: "info" | "error" | "ok";
  module: string | null;
  title: string;
  body: string | null;
  actions: { label: string; fill?: boolean }[];
  /** Time left in ms, or null for a toast that stays. */
  remainingMs: number | null;
  /** Changes when the toast was pushed again. */
  at: number;
};

/** What an overlay reports to the window that opened it. */
export type OverlayEvent =
  | { id: string; type: "action"; action: string }
  | { id: string; type: "fill"; request: number; item: NasWebFillItem; confirmOrigin?: string }
  | { id: string; type: "answer"; share: boolean }
  | { id: string; type: "dismiss" }
  | { id: string; type: "key"; key: string }
  /** The surface is on screen: its view has drawn it and been placed. */
  | { id: string; type: "placed" }
  /** The last toast has left the stack. */
  | { id: string; type: "idle" }
  | { id: string; type: "toast"; toast: number; op: "press" | "close" | "activate" | "submit"; index?: number; value?: string };

/** The window's answer to a `fill` report. */
export type OverlayReply = { id: string; request: number; error: string | null };

/** Where a surface opens from and how big the window that opened it is, so the overlay can place itself once measured. */
export type OverlayFrame = {
  anchor: { top: number; bottom: number; left: number } | null;
  /** Pins the surface this far from the window's right edge and its top or bottom edge, in place of an anchor. */
  pin?: { right: number; top?: number; bottom?: number };
  win: { width: number; height: number };
};

export type OverlayRect = { x: number; y: number; width: number; height: number };

const EVENT = "overlay-event";
const REPLY = "overlay-reply";

async function invoke<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const { invoke: call } = await import("@tauri-apps/api/core");
  return call<T>(command, args);
}

/** Whether surfaces can be drawn above a running page here: the desktop app. */
export function overlaysAvailable(): boolean {
  return isTauriRuntime() && !layeredActive();
}

/**
 * Opens (or replaces) surface `id` above the page; `rect` is the window's own rectangle, the room the surface measures itself in. Resolves true when a view
 * had to be made for it (once per id, the slow path); after that the view is kept and a surface opens in it within a few frames.
 */
export function openOverlay(id: string, surface: OverlaySurface, frame: OverlayFrame, rect: OverlayRect): Promise<boolean> {
  return invoke<boolean>("overlay_open", { id, surface: JSON.stringify({ ...surface, frame }), rect });
}

/** Closes surface `id`: its view is put away outside the window and kept. Closing one that is not open is not an error. */
export function closeOverlay(id: string): Promise<void> {
  return invoke("overlay_close", { id });
}

/** From inside an overlay: what it was asked to draw, or null when its surface was closed. */
export async function readOverlaySurface(id: string): Promise<(OverlaySurface & { frame: OverlayFrame }) | null> {
  try {
    return JSON.parse(await invoke<string>("overlay_surface", { id })) as OverlaySurface & { frame: OverlayFrame };
  } catch (error) {
    if (String(error).startsWith("not_found")) {
      return null;
    }
    throw error;
  }
}

/** One card an overlay draws, in its view's own coordinates: x, y, width, height, corner radius, opacity. Where the platform can, the view is cut to its cards. */
export type OverlayCard = [number, number, number, number, number, number];

/** The shadow cast under an overlay's cards: opacity, blur radius, drop. */
export type OverlayShadow = [number, number, number];

/** From inside an overlay: moves and sizes its own view once its content is drawn, cut to `cards` with `shadow` under them where the platform can. */
export function placeOverlay(id: string, rect: OverlayRect, focus = true, cards: OverlayCard[] = [], shadow: OverlayShadow | null = null): Promise<void> {
  return invoke("overlay_place", { id, rect, focus, cards, shadow });
}

/** From inside an overlay: tells the window that opened it what happened. */
export async function sendOverlayEvent(event: OverlayEvent): Promise<void> {
  const { emit } = await import("@tauri-apps/api/event");
  await emit(EVENT, event);
}

/** From the window: hears what overlays report. Returns the function that stops listening. */
export async function onOverlayEvent(listener: (event: OverlayEvent) => void): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event");
  return listen<OverlayEvent>(EVENT, (message) => listener(message.payload));
}

/** From the window: answers a `fill` report. */
export async function sendOverlayReply(reply: OverlayReply): Promise<void> {
  const { emit } = await import("@tauri-apps/api/event");
  await emit(REPLY, reply);
}

/** From inside an overlay: hears the window's answers. */
export async function onOverlayReply(listener: (reply: OverlayReply) => void): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event");
  return listen<OverlayReply>(REPLY, (message) => listener(message.payload));
}

/** From inside an overlay: hears that the window replaced its surface in place, so it reads the new description. */
export async function onOverlaySurface(listener: (id: string) => void): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event");
  return listen<string>("overlay-surface", (message) => listener(message.payload));
}

const CHIP_KEY = "chip-key";

/** From the window: passes an arrow, Enter or Escape pressed in the page's field on to the suggestion shown beside it. */
export async function sendChipKey(key: string): Promise<void> {
  const { emit } = await import("@tauri-apps/api/event");
  await emit(CHIP_KEY, key);
}

/** From inside the suggestion: hears the keys pressed in the page's field. Returns the function that stops listening. */
export async function onChipKey(listener: (key: string) => void): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event");
  return listen<string>(CHIP_KEY, (message) => listener(message.payload));
}
