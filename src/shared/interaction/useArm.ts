import { useEffect, useState } from "react";
import { ARM_MS } from "../motion";

/**
 * The in-place two-step for something that cannot be taken back: the first press arms one target (its row turns into the question),
 * the second runs it. It lets go by itself after {@link ARM_MS}, or when `disarm` is called (the pointer or focus left, Escape).
 */
export function useArm<T = string>(): { armed: T | null; arm: (target: T) => void; disarm: () => void } {
  const [armed, setArmed] = useState<T | null>(null);
  useEffect(() => {
    if (armed === null) {
      return undefined;
    }
    const timer = setTimeout(() => setArmed(null), ARM_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  return { armed, arm: setArmed, disarm: () => setArmed(null) };
}
