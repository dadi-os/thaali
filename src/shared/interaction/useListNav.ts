import { useEffect, useState, type KeyboardEvent } from "react";

/** Whether a scrolling list is within a few screens' rows of its end, so the next page is read before it is reached (arrowing down scrolls it too). */
export function nearEnd(list: HTMLElement): boolean {
  return list.scrollHeight - list.scrollTop - list.clientHeight < 800;
}

/** What {@link useListNav} hands back. */
export type ListNav = {
  /** The row the keyboard is on. */
  active: number;
  setActive: (index: number) => void;
  /** Put on the field the person types in: arrows, Home/End and Ctrl-N/P move, Enter chooses, Cmd/Ctrl-Enter chooses `modified`. */
  onKeyDown: (event: KeyboardEvent) => void;
};

/**
 * Keyboard movement through a filtered list whose focus stays in a text field (a palette, a link menu): the active row clamps to the list as it shrinks and returns to the top when `reset` changes
 * (the query). Escape is left to the caller's dismiss stack.
 */
export function useListNav(count: number, reset: string, choose: (index: number, modified: boolean) => void): ListNav {
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [reset]);
  const at = Math.min(active, Math.max(0, count - 1));
  return {
    active: at,
    setActive,
    onKeyDown: (event) => {
      const down = event.key === "ArrowDown" || (event.ctrlKey && event.key === "n");
      const up = event.key === "ArrowUp" || (event.ctrlKey && event.key === "p");
      if (down || up) {
        event.preventDefault();
        setActive(count === 0 ? 0 : (at + (down ? 1 : -1) + count) % count);
      } else if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        setActive(event.key === "Home" ? 0 : Math.max(0, count - 1));
      } else if (event.key === "Enter" && count > 0 && !event.nativeEvent.isComposing) {
        event.preventDefault();
        choose(at, event.metaKey || event.ctrlKey);
      }
    },
  };
}
