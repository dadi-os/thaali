import { useEffect, useRef, type KeyboardEvent } from "react";

/**
 * Enter pressed faster than a search can answer: on the first row of a list that is still the answer to the text before, it waits and then takes the first row of the right one, so typing and Enter
 * in one go never opens what was there before. `enter` takes the first row (`modified` is Cmd or Ctrl held). More typing drops the wait.
 * Hand each key press to the function returned; true when it has taken it.
 */
export function useSettledEnter(settled: boolean, query: string, enter: (modified: boolean) => void): (event: KeyboardEvent, active: number) => boolean {
  const waiting = useRef<{ query: string; modified: boolean } | null>(null);
  useEffect(() => {
    const held = waiting.current;
    if (held === null || (!settled && held.query === query)) {
      return;
    }
    waiting.current = null;
    if (held.query === query) {
      enter(held.modified);
    }
  });
  return (event, active) => {
    if (event.key !== "Enter" || settled || active !== 0 || event.nativeEvent.isComposing) {
      return false;
    }
    event.preventDefault();
    waiting.current = { query, modified: event.metaKey || event.ctrlKey };
    return true;
  };
}
