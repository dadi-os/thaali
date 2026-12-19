import { useEffect, useRef } from "react";

/** Whether the key event is the combination `combo` names, such as "mod+k" or "mod+shift+/": `mod` is Command on a Mac and Control elsewhere. */
export function matchesShortcut(event: KeyboardEvent, combo: string): boolean {
  const parts = combo.toLowerCase().split("+");
  const key = parts[parts.length - 1]!;
  const wantsMod = parts.includes("mod");
  const mod = navigator.platform.startsWith("Mac") ? event.metaKey : event.ctrlKey;
  return mod === wantsMod && event.shiftKey === parts.includes("shift") && event.altKey === parts.includes("alt") && event.key.toLowerCase() === key;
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

/** Like {@link useShortcut} for a set of `mod+<key>` chords: `handler` hears which key was pressed. The default action is prevented. */
export function useChords(keys: readonly string[], handler: (key: string) => void): void {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const key = keys.find((k) => matchesShortcut(event, `mod+${k}`));
      if (key !== undefined) {
        event.preventDefault();
        latest.current(key);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys.join("")]);
}
