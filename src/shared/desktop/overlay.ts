import { layeredActive } from "./layered";
import type { IconName } from "../ui/Icon";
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
  /** The stack of toasts, drawn above a running page. It never takes focus. */
  | { kind: "toasts"; toasts: OverlayToast[] };

/** A toast as the overlay draws it; the buttons and what they do stay in the window that owns the toast. */
export type OverlayToast = {
  id: number;
  tone: "info" | "error" | "ok";
  module: string | null;
  title: string;
  body: string | null;
  actions: { label: string; fill?: boolean }[];
  /** A line to change in the toast, as it stands. */
  edit: { value: string; confirmLabel: string; error: string | null } | null;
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

/** Opens (or replaces) surface `id` above the page at `rect`, in window coordinates. */
export function openOverlay(id: string, surface: OverlaySurface, frame: OverlayFrame, rect: OverlayRect): Promise<void> {
  return invoke("overlay_open", { id, surface: JSON.stringify({ ...surface, frame }), rect });
}

/** Closes surface `id`; closing one that is not open is not an error. */
export function closeOverlay(id: string): Promise<void> {
  return invoke("overlay_close", { id });
}

/** From inside an overlay: what it was asked to draw. */
export async function readOverlaySurface(id: string): Promise<OverlaySurface & { frame: OverlayFrame }> {
  return JSON.parse(await invoke<string>("overlay_surface", { id })) as OverlaySurface & { frame: OverlayFrame };
}

/** From inside an overlay: resizes and moves its own view once its content is measured. */
export function placeOverlay(id: string, rect: OverlayRect, focus = true): Promise<void> {
  return invoke("overlay_place", { id, rect, focus });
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
