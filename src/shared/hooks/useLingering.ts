import { useEffect, useRef, useState } from "react";

/**
 * `value` while it is present, and for `ms` after it goes null the last value it had, then null. A view driven by something that
 * blinks off and on (a task between two states, a poll that missed) keeps drawing instead of unmounting and remounting. The last
 * value is kept in a ref and only the expiry is state, so a caller that builds a new object on every render (as the thread's
 * helper pin does) never sets state in a loop.
 */
export function useLingering<Value>(value: Value | null, ms: number): Value | null {
  const last = useRef<Value | null>(value);
  if (value !== null) {
    last.current = value;
  }
  const [expired, setExpired] = useState(false);
  const present = value !== null;
  useEffect(() => {
    if (present) {
      setExpired(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setExpired(true), ms);
    return () => window.clearTimeout(timer);
  }, [present, ms]);
  return value ?? (expired ? null : last.current);
}
