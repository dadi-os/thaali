import { useEffect, useRef, type RefObject } from "react";
import { pressedKey } from "./shortcuts";

/** Modifier bits of CDP's input events, which a captured key carries. */
export const MODIFIER = { alt: 1, ctrl: 2, meta: 4, shift: 8 } as const;

/** What a page is told of a key: the fields of an input key event. */
export type PageKey = { t: "key_down" | "key_up"; key: string; code: string; key_code: number; text: string; modifiers: number };

/** The fields of a keyboard event the router reads, so a test can pass a plain object. */
export type KeyFields = Pick<KeyboardEvent, "key" | "code" | "keyCode" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing" | "repeat">;

/** What happens to a key press: the page gets it, or it stays the app's (and why). */
export type KeyRoute = { kind: "page"; key: Omit<PageKey, "t"> } | { kind: "paste" } | { kind: "app"; reason: "watching" | "reserved" | "os" | "composing" | "escape" };

/** Chords the operating system's menus own before the webview sees them; never forwarded and never intercepted. */
const OS_CHORDS = ["q", "h", "m", "tab", " ", "`"];

/** Chords that stay the app's while a viewer is driven: the address bar, tabs, history and zoom. Their handlers are bound through `useShortcut`. */
const RESERVED = [".", "l", "w", "t", "r", "[", "]", "=", "-", "0"];

/** Whether the event is the platform's command chord: Command on a Mac, Control elsewhere. */
function modOf(event: KeyFields, mac: boolean): boolean {
  return mac ? event.metaKey : event.ctrlKey;
}

/** The CDP modifier bitmask of an event. */
export function modifiersOf(event: Pick<KeyFields, "metaKey" | "ctrlKey" | "altKey" | "shiftKey">): number {
  return (event.altKey ? MODIFIER.alt : 0) | (event.ctrlKey ? MODIFIER.ctrl : 0) | (event.metaKey ? MODIFIER.meta : 0) | (event.shiftKey ? MODIFIER.shift : 0);
}

/** The text a key types, or "": a single character with no command chord, and Enter as a carriage return. */
function textOf(event: KeyFields, mac: boolean): string {
  if (event.key === "Enter") {
    return "\r";
  }
  return [...event.key].length === 1 && !modOf(event, mac) && !event.ctrlKey ? event.key : "";
}

/**
 * Decides where one key press goes. While watching the app owns every key. While driving the page owns them all except: the chords the operating system keeps
 * (Command Q, H, M, Tab and Space), the reserved set (`mod+.`, `mod+l`, `mod+w`, `mod+t`, `mod+r`, `mod+[`, `mod+]`, `mod+1` to `mod+9`, and the zoom chords `mod+=`, `mod+-`, `mod+0`), Escape (the app's so a person can always leave; Shift
 * with Escape sends one to the page), and anything inside an input method's composition, which arrives as text. Paste is its own route: the clipboard's text is read from the `paste` event.
 */
export function routeKey(event: KeyFields, { mac, driving }: { mac: boolean; driving: boolean }): KeyRoute {
  if (!driving) {
    return { kind: "app", reason: "watching" };
  }
  if (event.isComposing || event.keyCode === 229) {
    return { kind: "app", reason: "composing" };
  }
  const mod = modOf(event, mac);
  // Read as the shortcut matcher reads it, so a reserved chord held with Option (Delete Tab) is the app's too.
  const key = pressedKey(event);
  if (mod && mac && OS_CHORDS.includes(key)) {
    return { kind: "app", reason: "os" };
  }
  if (mod && (RESERVED.includes(key) || /^[1-9]$/.test(key))) {
    return { kind: "app", reason: "reserved" };
  }
  if (event.key === "Escape" && !event.shiftKey) {
    return { kind: "app", reason: "escape" };
  }
  if (mod && key === "v") {
    return { kind: "paste" };
  }
  return { kind: "page", key: { key: event.key, code: event.code, key_code: event.keyCode, text: textOf(event, mac), modifiers: modifiersOf(event) } };
}

/** What {@link useKeyCapture} reports to. */
export type KeyCaptureOptions = {
  /** The page owns the keyboard; false leaves every key to the app. */
  driving: boolean;
  onKey: (key: PageKey) => void;
  /** Text to insert whole: a committed composition or a paste. */
  onText: (text: string) => void;
  /** The uncommitted text of an input method as it changes, with its caret or selection, so the page shows it; empty when it ends. Optional: without it only the committed text reaches the page. */
  onComposition?: (composition: { text: string; selection_start: number; selection_end: number }) => void;
};

/**
 * Captures the keyboard for a viewer on its hidden text field, the one element that takes keys, input-method composition and paste. A key the page owns
 * is sent to it and goes no further (so Planner's plain letters and `mod+k` do nothing under it); a reserved or system chord is left to bubble to the window's own shortcuts. The
 * committed text of a composition and a pasted clipboard arrive as text, never as key events.
 */
export function useKeyCapture(field: RefObject<HTMLTextAreaElement | null>, options: KeyCaptureOptions): void {
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    const element = field.current;
    if (element === null) {
      return undefined;
    }
    const mac = navigator.platform.startsWith("Mac");
    const down = (event: KeyboardEvent): void => {
      const route = routeKey(event, { mac, driving: latest.current.driving });
      if (route.kind === "page") {
        event.preventDefault();
        event.stopPropagation();
        latest.current.onKey({ t: "key_down", ...route.key });
      } else if (route.kind === "paste") {
        event.stopPropagation();
      } else if (route.reason === "composing") {
        event.stopPropagation();
      }
    };
    const up = (event: KeyboardEvent): void => {
      const route = routeKey(event, { mac, driving: latest.current.driving });
      if (route.kind === "page") {
        event.preventDefault();
        event.stopPropagation();
        latest.current.onKey({ t: "key_up", ...route.key });
      }
    };
    const composing = (): void => {
      if (latest.current.driving) {
        latest.current.onComposition?.({ text: element.value, selection_start: element.selectionStart, selection_end: element.selectionEnd });
      }
    };
    const composed = (event: CompositionEvent): void => {
      if (latest.current.driving) {
        latest.current.onComposition?.({ text: "", selection_start: 0, selection_end: 0 });
        if (event.data) {
          latest.current.onText(event.data);
        }
      }
      element.value = "";
    };
    const pasted = (event: ClipboardEvent): void => {
      event.preventDefault();
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (latest.current.driving && text !== "") {
        latest.current.onText(text);
      }
    };
    element.addEventListener("keydown", down);
    element.addEventListener("keyup", up);
    element.addEventListener("compositionupdate", composing);
    element.addEventListener("compositionend", composed);
    element.addEventListener("paste", pasted);
    return () => {
      element.removeEventListener("keydown", down);
      element.removeEventListener("keyup", up);
      element.removeEventListener("compositionupdate", composing);
      element.removeEventListener("compositionend", composed);
      element.removeEventListener("paste", pasted);
    };
  }, [field]);
}
