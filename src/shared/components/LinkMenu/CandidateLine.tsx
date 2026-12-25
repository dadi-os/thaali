import { memo } from "react";
import { MarkedText } from "../../ui/MarkedText";
import { CandidateMark } from "./CandidateMark";
import type { LinkMark } from "./candidates";

/** Props of {@link CandidateLine}. */
export type CandidateLineProps = {
  mark: LinkMark;
  label: string;
  /** Indices of `label` the typed text matched. */
  at: number[];
  /** Where it lives or what it is, quieter than the label. */
  detail: string;
  /** The detail is a path: with too little room it loses its front, where any other loses its end. */
  detailIsPath?: boolean;
};

/** What a row that links or opens something reads: its mark, its name, and the detail in the room the name leaves. The name is cut only when it is longer than the row. */
export const CandidateLine = memo(function CandidateLine({ mark, label, at, detail, detailIsPath = false }: CandidateLineProps) {
  return (
    <>
      <span className="relative flex size-4 flex-none items-center justify-center text-ink-muted">
        <CandidateMark mark={mark} />
      </span>
      <span className="relative min-w-0 truncate">
        <MarkedText text={label} at={at} />
      </span>
      <span dir={detailIsPath ? "rtl" : undefined} className="relative min-w-0 flex-1 truncate text-left text-[12.5px] text-ink-faint">
        <bdi>{detail}</bdi>
      </span>
    </>
  );
});

/** The quiet heading over the first row of a group, null for the rows after it. */
export function GroupHeading({ group, previous }: { group: string; previous: string | undefined }) {
  return group === previous ? null : (
    <p role="presentation" className="px-3 pt-2.5 pb-1 text-[11.5px] font-semibold text-ink-faint">
      {group}
    </p>
  );
}
