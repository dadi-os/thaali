import type { WorkUsage } from "../../../types/hath";
import { countNoun } from "../../../shared/lib/ux/plural";
import { workTokens } from "./words";

/** The usage of a block in full, for the tooltip on its pill: the total, then each part, then plainly how many model calls and how many tool calls. */
export function UsageBreakdown({ usage, toolCalls }: { usage: WorkUsage; toolCalls: number }) {
  const line = (label: string, count: number) => (
    <span className="flex justify-between gap-4">
      <span>{label}</span>
      <span className="tabular-nums">{count.toLocaleString()}</span>
    </span>
  );
  return (
    <span className="flex min-w-[180px] flex-col gap-0.5">
      <span className="font-semibold">{`${workTokens(usage).toLocaleString()} tokens processed`}</span>
      {line("Read from cache", usage.cache_read)}
      {line("Written to cache", usage.cache_write)}
      {line("Read fresh", usage.input_tokens)}
      {line("Written", usage.output_tokens)}
      <span className="mt-1 flex flex-col gap-0.5 border-t border-rule pt-1">
        <span>{`${usage.calls.toLocaleString()} model ${countNoun(usage.calls, "call")}`}</span>
        <span>{`${toolCalls.toLocaleString()} tool ${countNoun(toolCalls, "call")}`}</span>
      </span>
    </span>
  );
}
