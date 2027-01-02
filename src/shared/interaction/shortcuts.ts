import { useEffect, useRef } from "react";

/** Whether the key event is the combination `combo` names, such as "mod+k", "mod+shift+/" or "ctrl+tab": `mod` is Command on a Mac and Control elsewhere, `ctrl` is Control everywhere. */
export function matchesShortcut(event: KeyboardEvent, combo: string): boolean {
  const parts = combo.toLowerCase().split("+");
  const key = parts[parts.length - 1]!;
  const wantsMod = parts.includes("mod");
  const wantsCtrl = parts.includes("ctrl");
  const mac = navigator.platform.startsWith("Mac");
  // `ctrl` is the Control key itself (Ctrl+Tab); `mod` is Command on a Mac and Control elsewhere.
  const modOk = mac ? event.metaKey === wantsMod && event.ctrlKey === wantsCtrl : event.ctrlKey === (wantsMod || wantsCtrl);
  // AltGr reads as Control with Alt on Windows: that is typing, never a combination.
  if (event.altKey && event.getModifierState?.("AltGraph") === true) {
    return false;
  }
  return modOk && event.shiftKey === parts.includes("shift") && event.altKey === parts.includes("alt") && pressedKey(event) === key;
}

/** The key of a press as a combination names it. With Alt (Option) held a letter key types another character (Option+W is ∑ on a Mac), so the letter is read from the key's place on the keyboard. */
export function pressedKey(event: Pick<KeyboardEvent, "key" | "code" | "altKey">): string {
  return event.altKey && /^Key[A-Z]$/.test(event.code ?? "") ? event.code.slice(3).toLowerCase() : event.key.toLowerCase();
}

/** Whether a key press is going into a text field, where a plain letter is text and not a shortcut. */
function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select") !== null);
}

/**
 * Run `handler` when `combo` is pressed anywhere in the window. The one place a keyboard shortcut is bound: the
 * same combination is what an action's `shortcut` field shows in menus. The default action is prevented when it runs.
 * With `unlessTyping`, a press inside a text field is left alone, for plain-letter shortcuts.
 */
export function useShortcut(combo: string, handler: () => void, options: { unlessTyping?: boolean } = {}): void {
  const unlessTyping = options.unlessTyping === true;
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (unlessTyping && isTyping(event.target)) {
        return;
      }
      if (matchesShortcut(event, combo)) {
        event.preventDefault();
        latest.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [combo, unlessTyping]);
}

/** Like {@link useShortcut} for a set of combinations: `handler` hears which one was pressed, and the event, whose `repeat` says the key is being held. The default action is prevented. A `claim` that answers false leaves the press alone, for a surface that wants the key itself. */
export function useChords(combos: readonly string[], handler: (combo: string, event: KeyboardEvent) => void, claim?: (combo: string, event: KeyboardEvent) => boolean): void {
  const latest = useRef(handler);
  latest.current = handler;
  const claimed = useRef(claim);
  claimed.current = claim;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const combo = combos.find((c) => matchesShortcut(event, c));
      if (combo !== undefined && claimed.current?.(combo, event) !== false) {
        event.preventDefault();
        latest.current(combo, event);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [combos.join(" ")]);
}

/** Turn a key combination such as "mod+shift+k" into what a tooltip says: ⌘⇧K on a Mac. */
export function shortcutLabel(shortcut: string): string {
  const mac = navigator.platform.startsWith("Mac");
  return shortcut
    .split("+")
    .map((part) => {
      switch (part) {
        case "mod":
          return mac ? "⌘" : "Ctrl";
        case "shift":
          return mac ? "⇧" : "Shift";
        case "alt":
          return mac ? "⌥" : "Alt";
        case "arrowleft":
          return "←";
        case "arrowright":
          return "→";
        case "arrowup":
          return "↑";
        case "arrowdown":
          return "↓";
        case "enter":
          return "↵";
        default:
          return part.length === 1 ? part.toUpperCase() : part;
      }
    })
    .join(mac ? "" : "+");
}
