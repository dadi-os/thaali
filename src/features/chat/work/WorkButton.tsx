import { wakeLine, type Wake } from "./wake";
import { useEffect, useRef, useState } from "react";
import { TextLink } from "../../../shared/ui/Button";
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
  /** Its earlier entries are on an older page: `partial`, whether that page is `loading` or its read `failed`, and how to read it. */
  earlier?: { partial: boolean; loading: boolean; failed: boolean; load: () => void };
  /** What woke it, when no thread message sits above it: a faint line under the pill says so. */
  wake?: Wake | null;
};

/** Pages read on their own when a long block opens, before it asks with a button; a page is 100 units. */
const AUTO_PAGES = 5;

/**
 * The agent's finished work between two messages, as Hath groups it, drawn as the status pill it was: "Worked for 3 min · 6 tool
 * calls · 264k tokens" (Hath's active time, gaps left out; its tool calls, `yield` left out; every token its calls processed, the
 * parts and the model and tool calls in its tooltip), or "Failed after 40s" in the error tone. Opened, the same pill grows out to
 * the sides and down to the column's width and holds everything the block did. A running block is not drawn here; the live pill
 * above the composer carries it, and when it stops that pill lands here. Its content comes with it from `/thread`, so it opens at once.
 */
export function WorkButton({ agentId, block, earlier, wake = null }: WorkButtonProps) {
  const failed = block.failed;
  const calls = block.tool_calls;
  const tokens = workTokens(block.usage);
  const quiet = `${calls > 0 ? ` · ${calls} tool ${countNoun(calls, "call")}` : ""}${tokens > 0 ? ` · ${compactTokens(tokens)} tokens` : ""}`;
  const pages = useRef(0);
  const [reading, setReading] = useState(false);
  const partial = earlier?.partial ?? false;
  const wait = earlier?.loading ?? false;
  const failed2 = earlier?.failed ?? false;
  // Opened while earlier entries are unread: read pages until the block is whole, a few on its own, then on a button.
  useEffect(() => {
    if (!reading || !partial || wait || failed2 || pages.current >= AUTO_PAGES) {
      return;
    }
    pages.current += 1;
    earlier?.load();
  }, [reading, partial, wait, failed2, earlier]);
  const head =
    !partial ? null : (
      <div className="px-1.5 pb-2 text-[12px] text-ink-ghost">
        {wait ? (
          "Loading earlier steps…"
        ) : failed2 || pages.current >= AUTO_PAGES ? (
          <TextLink
            className="text-[12px]"
            onClick={() => {
              pages.current = AUTO_PAGES - 1;
              earlier?.load();
            }}
          >
            {failed2 ? "Could not load earlier steps. Try again" : "Show earlier steps"}
          </TextLink>
        ) : null}
      </div>
    );
  return (
    <div className="work-row" data-pill-column="" data-work-id={block.id}>
      <WorkPill
        kind={failed ? "failed" : "worked"}
        label={failed ? `Failed after ${spanWords(block.active_ms)}` : `Worked for ${spanWords(block.active_ms)}`}
        quiet={quiet}
        grow="down"
        tooltip={<UsageBreakdown usage={block.usage} toolCalls={calls} />}
        body={
          <>
            {head}
            <WorkBody agentId={agentId} block={block} />
          </>
        }
        onOpenChange={(open) => {
          setReading(open);
        }}
        flight={{ blockId: block.id, as: "lands" }}
      />
      {wake === null || wakeLine(wake) === null ? null : <div className="pt-1 text-center text-[11.5px] text-ink-ghost">{wakeLine(wake)}</div>}
    </div>
  );
}
