import type { ReactNode } from "react";
import { motion } from "motion/react";
import { FADE } from "../../../shared/motion";

/** Props of {@link Notice}. */
export type NoticeProps = {
  title: string;
  /** What happened, in a sentence. */
  detail?: string;
  /** The path or other fact the state is about, set in mono. */
  subject?: string;
  /** What to do next. */
  children?: ReactNode;
  /** A failure speaks in the error tone; the rest are calm. */
  tone?: "error" | "calm";
};

/** A file tab's state in type alone, no mark: loading, offline, failed, gone, forbidden, too large and the rest each say their own title so none reads as another. */
export function Notice({ title, detail, subject, children, tone = "calm" }: NoticeProps) {
  return (
    <motion.div role={tone === "error" ? "alert" : "status"} {...FADE} className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-8 py-10 text-center">
      <span className={`text-[15px] font-semibold ${tone === "error" ? "text-error" : "text-ink"}`}>{title}</span>
      {detail === undefined ? null : (
        <span data-selectable className="max-w-[34rem] text-[13px] leading-5 text-ink-muted [overflow-wrap:anywhere]">
          {detail}
        </span>
      )}
      {subject === undefined ? null : (
        <span data-selectable className="max-w-[34rem] font-mono text-[12px] leading-5 text-ink-faint [overflow-wrap:anywhere]">
          {subject}
        </span>
      )}
      {children === undefined ? null : <div className="mt-2 flex flex-wrap items-center justify-center gap-2">{children}</div>}
    </motion.div>
  );
}

/** The few grey bars a file or a terminal shows while its first answer is on the way; while its tab is arriving from the blank page they stay away (`cmd-wait`), so what loads in that time arrives once. */
export function Loading({ label }: { label: string }) {
  return (
    <div aria-label={label} aria-busy className="cmd-wait flex flex-col gap-2.5 px-6 py-6">
      {[72, 54, 88, 40, 66, 58].map((width) => (
        <span key={width} className="h-2.5 animate-pulse rounded-full bg-rule/60" style={{ width: `${width}%` }} />
      ))}
    </div>
  );
}
