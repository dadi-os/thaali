import type { WorkBlock } from "../../../types/hath";
import { countNoun } from "../../../shared/lib/ux/plural";
import { UsageBreakdown } from "./UsageBreakdown";
import { WorkBody } from "./WorkBody";
import { WorkPill } from "./WorkPill";
import { compactTokens, spanWords, workTokens } from "./words";

/** Props of {@link WorkButton}. */
export type WorkButtonProps = {
  agentId: string;
  block: WorkBlock;
};

/**
 * The agent's finished work between two messages, as Hath groups it, drawn as the status pill it was: "Worked for 3 min · 6 tool
 * calls · 264k tokens" (Hath's active time, gaps left out; its tool calls, `yield` left out; every token its calls processed, the
 * parts and the model and tool calls in its tooltip), or "Failed after 40s" in the error tone. Opened, the same pill grows out to
 * the sides and down to the column's width and holds everything the block did. A running block is not drawn here; the live pill
 * above the composer carries it, and when it stops that pill lands here. Its content comes with it from `/thread`, so it opens at once.
 */
export function WorkButton({ agentId, block }: WorkButtonProps) {
  const failed = block.failed;
  const calls = block.tool_calls;
  const tokens = workTokens(block.usage);
  const quiet = `${calls > 0 ? ` · ${calls} tool ${countNoun(calls, "call")}` : ""}${tokens > 0 ? ` · ${compactTokens(tokens)} tokens` : ""}`;
  return (
    <div className="work-row" data-pill-column="" data-work-id={block.id}>
      <WorkPill
        kind={failed ? "failed" : "worked"}
        label={failed ? `Failed after ${spanWords(block.active_ms)}` : `Worked for ${spanWords(block.active_ms)}`}
        quiet={quiet}
        grow="down"
        tooltip={<UsageBreakdown usage={block.usage} toolCalls={calls} />}
        body={<WorkBody agentId={agentId} block={block} />}
        flight={{ blockId: block.id, as: "lands" }}
      />
    </div>
  );
}
