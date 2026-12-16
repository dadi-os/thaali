import { useEffect, useState } from "react";

/** Time per character deleted, in ms. */
const DELETE_MS = 16;
/** The whole typing of the new text, at most, in ms. */
const TYPE_TOTAL_MS = 520;

/**
 * Text that, when it replaces `from`, is rubbed out from its end one character at a time and the new text typed in, so a pill
 * that changes what it says (working to Worked for 3 min) reads as one line rewritten rather than swapped. Shows `text` at once
 * when there is nothing to rub out or motion is reduced. Returns what is shown so far.
 */
export function useRetyped(text: string, from: string | undefined, reduced: boolean): string {
  const [shown, setShown] = useState(from === undefined || reduced || from === text ? text : from);
  useEffect(() => {
    if (shown === text) {
      return undefined;
    }
    if (reduced || from === undefined) {
      setShown(text);
      return undefined;
    }
    let cancelled = false;
    let at = shown.length;
    let typing = false;
    const step = () => {
      if (cancelled) {
        return;
      }
      if (!typing) {
        at -= 1;
        setShown(from.slice(0, Math.max(0, at)));
        if (at <= 0) {
          typing = true;
        }
        window.setTimeout(step, DELETE_MS);
        return;
      }
      at += 1;
      setShown(text.slice(0, at));
      if (at < text.length) {
        window.setTimeout(step, Math.max(6, Math.min(24, TYPE_TOTAL_MS / text.length)));
      }
    };
    const first = window.setTimeout(step, 140);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, from, reduced]);
  return shown;
}
