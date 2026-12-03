import { useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import type { WorkEntry } from "../../../types/hath";
import { TextLink } from "../../../shared/ui/Button";

/** The lines a thought shows before "Read more". */
const CLAMP_LINES = 3;
const LINE_PX = 18;

/** One thought at the thread's root: a quiet italic passage on a sage rule, cut to three lines with "Read more" that opens it where it stands. */
export function ThoughtRow({ text }: { text: string }) {
  const reduced = useReducedMotion() ?? false;
  const [open, setOpen] = useState(false);
  const [natural, setNatural] = useState(0);
  const body = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = body.current;
    if (el === null) {
      return undefined;
    }
    const measure = () => setNatural(el.scrollHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text]);
  const clamped = CLAMP_LINES * LINE_PX;
  const cuts = natural > clamped + 2;
  return (
    <div className="thought-row flex flex-col items-start gap-0.5 border-l-2 border-sage-line pl-2.5">
      <span
        ref={body}
        data-selectable
        className="block overflow-hidden text-[12.5px] leading-[18px] whitespace-pre-wrap text-ink-muted italic [overflow-wrap:anywhere]"
        style={{ maxHeight: open || !cuts ? Math.max(natural, clamped) : clamped, transition: reduced ? "none" : "max-height 260ms var(--ease)" }}
      >
        {text}
      </span>
      {cuts ? (
        <TextLink className="text-[12px]" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Read more"}
        </TextLink>
      ) : null}
    </div>
  );
}

/** What a finished block's agent thought, at the thread's root in time order: each turn's thinking, above the block's pill that covers the calls and arrivals. */
export function ThinkingRows({ entries }: { entries: WorkEntry[] }) {
  const thoughts = entries.flatMap((entry) => (entry.type === "turn" && entry.thinking !== null ? [{ ord: entry.ord, text: entry.thinking }] : []));
  if (thoughts.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2 pb-2" aria-label="What the agent thought">
      {thoughts.map((thought) => (
        <ThoughtRow key={thought.ord} text={thought.text} />
      ))}
    </div>
  );
}
