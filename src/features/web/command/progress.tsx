import { useEffect, useRef, useState } from "react";
import { PROGRESS } from "../../../shared/motion";

/** What the line shows: how far along, 0 to 1, and whether the work has just ended (the line fills and goes). */
export type Progress = { value: number; done: boolean };

/**
 * How far along the bar's work is, for its one line: a page loading, dadi being asked, dadi still reading the files. `measured` is the figure the work reports, 0 to 1, or null when it
 * reports none: then the line advances steadily toward the end and never reaches it. Either way it only ever moves right, fills when the work ends, and is null while there is nothing to show.
 */
export function useProgress(active: boolean, measured: number | null): Progress | null {
  const [shown, setShown] = useState<Progress | null>(null);
  const figure = useRef(measured);
  figure.current = measured;
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const start = () => setShown({ value: Math.max(PROGRESS.from, figure.current ?? 0), done: false });
    const advance = () =>
      setShown((held) => {
        if (held === null || held.done) {
          return held;
        }
        const next = figure.current === null ? held.value + (PROGRESS.ceiling - held.value) * PROGRESS.gain : Math.max(held.value, Math.min(1, figure.current));
        return next === held.value ? held : { value: next, done: false };
      });
    // The steps are counted from the line showing, not from the work starting.
    let step: ReturnType<typeof setInterval> | undefined;
    const wait = setTimeout(() => {
      start();
      step = setInterval(advance, PROGRESS.stepMs);
    }, PROGRESS.waitMs);
    return () => {
      clearTimeout(wait);
      clearInterval(step);
      // The work ended: a line that was showing fills, and one that never showed stays away.
      setShown((held) => (held === null ? null : { value: 1, done: true }));
    };
  }, [active]);
  // A figure the work reports is shown as it comes, not at the next step.
  useEffect(() => {
    if (measured !== null) {
      setShown((held) => (held === null || held.done || measured <= held.value ? held : { value: Math.min(1, measured), done: false }));
    }
  }, [measured]);
  const done = shown?.done === true;
  useEffect(() => {
    if (!done) {
      return undefined;
    }
    const gone = setTimeout(() => setShown((held) => (held?.done === true ? null : held)), PROGRESS.doneMs);
    return () => clearTimeout(gone);
  }, [done]);
  return shown;
}

/** The bar's progress line, along its lower edge: it fills from the left and completes. `words` says what is being waited for, to a screen reader. */
export function ProgressLine({ progress, words }: { progress: Progress | null; words: string }) {
  return progress === null ? null : (
    <span className="cmd-progress" role="progressbar" aria-label={words} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.value * 100)} data-done={progress.done ? "" : undefined}>
      <i style={{ transform: `scaleX(${progress.value})` }} />
    </span>
  );
}
