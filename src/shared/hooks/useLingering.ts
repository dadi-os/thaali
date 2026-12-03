import { useEffect, useRef, useState } from "react";

/**
 * `value` while it is present, and for `ms` after it goes null the last value it had, then null. A view driven by something that
 * blinks off and on (a task between two states, a poll that missed) keeps drawing instead of unmounting and remounting. The last
 * value is kept in a ref and only the expiry is state, so a caller that builds a new object on every render (as the thread's
 * helper pin does) never sets state in a loop.
 *
 * `scope` names what the value belongs to (the open agent): a new scope starts clean, so what the old scope last had is gone
 * in the same render, never held for `ms` under the new one.
 */
export function useLingering<Value>(value: Value | null, ms: number, scope: unknown = null): Value | null {
  const held = useRef<{ scope: unknown; last: Value | null }>({ scope, last: value });
  if (held.current.scope !== scope) {
    held.current = { scope, last: value };
  }
  if (value !== null) {
    held.current.last = value;
  }
  const [expiredFor, setExpiredFor] = useState<unknown>(undefined);
  const present = value !== null;
  useEffect(() => {
    if (present) {
      setExpiredFor(undefined);
      return undefined;
    }
    const timer = window.setTimeout(() => setExpiredFor(scope), ms);
    return () => window.clearTimeout(timer);
  }, [present, ms, scope]);
  return value ?? (expiredFor === scope ? null : held.current.last);
}
