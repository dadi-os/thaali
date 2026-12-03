import type { WorkBlock } from "../../../types/hath";
import type { HeldThought } from "../../../shared/lib/thought";
import { LiveThinking, WorkEntryList } from "./WorkEntries";

/** Props of {@link WorkBody}. */
export type WorkBodyProps = {
  agentId: string;
  block: WorkBlock;
  /** What the model call in flight is thinking, for a running block; null otherwise. */
  thought?: HeldThought | null;
};

/**
 * A work block's content, everything its page carried: its entries, and while it runs the model call in flight with all of its
 * thinking so far. Both the "Worked for" block in the thread and the status pill's expansion draw it.
 */
export function WorkBody({ agentId, block, thought = null }: WorkBodyProps) {
  const drawn = block.entries.some((entry) => entry.type !== "message");
  return (
    <div className="flex flex-col gap-3">
      {!drawn && thought === null ? <span className="px-1.5 text-[12.5px] text-ink-muted">{block.running ? "Starting…" : "Nothing recorded."}</span> : null}
      {drawn ? <WorkEntryList entries={block.entries} agentId={agentId} /> : null}
      <LiveThinking thought={thought} />
    </div>
  );
}
