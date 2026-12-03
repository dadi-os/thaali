import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { WorkBlock, WorkUsage } from "../../../types/hath";
import { formatSpan } from "../../../shared/lib/ux/time";
import { countNoun } from "../../../shared/lib/ux/plural";
import { EASE } from "../../../shared/motion";
import { Caret } from "../../../shared/ui/Caret";
import { Icon } from "../../../shared/ui/Icon";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { ProcessingMark } from "../ActivityChip";
import { WorkTranscript } from "./WorkTranscript";
import { workKey } from "../../../shared/hooks/useEvents";
import { prefetchWork } from "./useWork";
import { compactTokens, spanWords, workTokens } from "./words";

/** How the block's transcript opens and closes: its height eases over 220 ms while it fades, at once under reduced motion. */
const OPEN = {
  initial: { opacity: 0, height: 0 },
  animate: { opacity: 1, height: "auto" },
  exit: { opacity: 0, height: 0 },
  transition: { height: { duration: 0.22, ease: EASE }, opacity: { duration: 0.18, ease: EASE, delay: 0.04 } },
} as const;

/** How often a running block's working time moves on, in ms. */
const TICK_MS = 1000;

/** A running block's working time, from Hath's `active_ms` as read, ticking each second on its own so the button never draws again for the clock. */
function Elapsed({ activeMs }: { activeMs: number }) {
  const [read] = useState(() => ({ activeMs, at: Date.now() }));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return <span aria-hidden>{formatSpan(read.activeMs + Math.max(0, now - read.at))}</span>;
}

/** The block's usage in full, for the tooltip on its button: the total, then each part, then plainly how many model calls and how many tool calls. */
function UsageBreakdown({ usage, toolCalls }: { usage: WorkUsage; toolCalls: number }) {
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

/** Props of {@link WorkButton}. */
export type WorkButtonProps = {
  agentId: string;
  block: WorkBlock;
};

/**
 * The agent's work between two messages, as Hath groups it: a compact button centred there, "Worked for 3 min · 6 tool calls ·
 * 264k tokens" (Hath's active time, gaps left out; its tool calls, `yield` left out; every token its calls processed, the parts in
 * its tooltip), "Failed after 40s" in the error tone when its latest work failed, and the working dots and the time ticking while
 * the agent works in it. It carries no time of its own. Opened, it is the block's entries as one flat list. A running block is
 * open and live and stays open; when it stops running it closes, unless Ankur opened or closed it himself. Its entries are read
 * only while it is open.
 */
export function WorkButton({ agentId, block }: WorkButtonProps) {
  const reduced = useReducedMotion() ?? false;
  const running = block.running;
  const queryClient = useQueryClient();
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [reading, setReading] = useState(false);
  const open = chosen ?? running;
  const warm = () => void prefetchWork(queryClient, agentId, block.id);
  /** Opening waits for the block's first read (started on hover and focus, so usually done), so it opens on its entries; closing is at once. */
  const toggle = async () => {
    if (reading) {
      return;
    }
    if (open || queryClient.getQueryData(workKey(agentId, block.id)) !== undefined) {
      setChosen(!open);
      return;
    }
    setReading(true);
    await prefetchWork(queryClient, agentId, block.id);
    setReading(false);
    setChosen(true);
  };
  const failed = block.failed && !running;
  const calls = block.tool_calls;
  const tokens = workTokens(block.usage);
  const what = running ? "Working" : failed ? `Failed after ${spanWords(block.active_ms)}` : `Worked for ${spanWords(block.active_ms)}`;
  const button = (
    <button type="button" className="work-btn ui-trans" aria-expanded={open} aria-busy={reading} onPointerEnter={warm} onFocus={warm} onClick={() => void toggle()}>
      {running ? (
        <ProcessingMark />
      ) : failed ? (
        <Icon name="alert" size={13} />
      ) : (
        <span className="work-btn__bolt">
          <Icon name="bolt" size={11} style={{ fill: "currentColor", strokeLinejoin: "round" }} />
        </span>
      )}
      <span className="min-w-0 truncate">
        {what}
        {running ? (
          <>
            <span className="sr-only">{`, for ${formatSpan(block.active_ms)} so far`}</span>
            {" · "}
            <Elapsed key={block.active_ms} activeMs={block.active_ms} />
          </>
        ) : null}
        {calls > 0 ? <span className="work-btn__quiet">{` · ${calls} tool ${countNoun(calls, "call")}`}</span> : null}
        {tokens > 0 ? <span className="work-btn__quiet">{` · ${compactTokens(tokens)} tokens`}</span> : null}
      </span>
      <Caret points={open ? "down" : "right"} line="row" />
    </button>
  );
  return (
    <div className={`work-row ${failed ? "work-row--failed" : ""} ${running ? "work-row--running" : ""}`} data-work-id={block.id}>
      <div className="flex justify-center">{tokens > 0 ? <Tooltip content={<UsageBreakdown usage={block.usage} toolCalls={calls} />}>{button}</Tooltip> : button}</div>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div key="content" {...OPEN} transition={reduced ? { duration: 0 } : OPEN.transition} className="overflow-hidden">
            <div className="pt-2 pb-1">
              <div className="work-row__transcript">
                <WorkTranscript agentId={agentId} block={block} />
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
