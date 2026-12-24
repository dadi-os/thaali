import { useRef } from "react";
import type { AgentPresence, PresenceState, WorkBlock } from "../../types/hath";
import { AnimatePresence, motion } from "motion/react";
import { UsageBreakdown } from "./work/UsageBreakdown";
import { WorkBody } from "./work/WorkBody";
import { useLanded } from "./work/flight";
import { WorkPill } from "./work/WorkPill";
import { useThought } from "./work/useThread";
import { StatusDetail } from "./work/StatusDetail";
import { ToolGlyphs } from "../../shared/components/Thread/ToolGlyphs";
import type { ToolsInUse } from "../agents/sessions";
import { FAILURE_TINT, isFailureWake, wakeHeader, wakeOf } from "./work/wake";

export type ActivityChipProps = {
  /** The open agent's presence state; undefined until the agent is listed. */
  state: PresenceState | undefined;
  /** Hath's presence for the agent: the pill opens onto what it says (activity, how long, what it waits on) even before a block exists. */
  presence?: AgentPresence;
  /** The open agent's id, whose thought in flight the expansion shows. */
  agentId: string;
  /** The block the agent is working in now (from `/thread`); null when it is idle, waiting, or the thread is not read yet. With one, the pill opens. */
  block: WorkBlock | null;
  /** Ankur's own message sits directly above the block in the thread: it is the cause, so no wake line is drawn. */
  afterUser?: boolean;
  /** The tools the agent is using now, as icons after the pill's word. */
  tools?: ToolsInUse;
};

/** The thread's one activity word: `working` while the agent's loop runs, `waiting` once it ended with a watch, null otherwise. Never names a tool or a target. */
export function activityLabel(state: PresenceState | undefined): string | null {
  return state === "working" || state === "waiting" ? state : null;
}

/**
 * The live status pill above the composer: the same {@link WorkPill} as every "Worked for" block, saying `working` or `waiting`.
 * Hovering a working pill tells its model calls, tool calls and tokens; pressing it grows it up over the thread into everything
 * the agent is thinking and doing now, live. When the agent stops, the pill leaves for the thread and lands there as its block;
 * the landed block is forgotten once the agent is no longer active, so the next send shows the pill at once, before its block exists.
 */
export function ActivityChip({ state, presence, agentId, block, afterUser = false, tools }: ActivityChipProps) {
  const carried = useRef<string | undefined>(undefined);
  const active = activityLabel(state);
  carried.current = active === null ? undefined : (block?.id ?? carried.current);
  const landed = useLanded(carried.current);
  const label = landed && block === null ? null : active;
  const working = state === "working";
  const thought = useThought(agentId);
  // The cause line of the block this pill carries sits directly above it, as it will above the block once it lands in the thread.
  const wake = block === null ? null : wakeOf(block, afterUser);
  const cause = wakeHeader(wake);
  return (
    <AnimatePresence initial={false}>
      {label ? (
        <motion.div key="activity-chip" className="pointer-events-auto flex flex-col items-center" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0 } }} transition={{ duration: 0.28 }}>
          {cause === null ? null : (
            <div data-wake-cause className="px-4 pb-1.5 text-center text-[12px] text-ink-ghost" style={isFailureWake(wake) ? FAILURE_TINT : undefined}>
              {cause}
            </div>
          )}
          <WorkPill
            kind={working ? "working" : "waiting"}
            label={label}
            glyphs={tools === undefined ? undefined : <ToolGlyphs tools={tools} className="opacity-70" />}
            grow="up"
            follow
            tooltip={block !== null ? <UsageBreakdown usage={block.usage} toolCalls={block.tool_calls} /> : undefined}
            summary={presence === undefined ? undefined : <StatusDetail presence={presence} />}
            body={block !== null ? <WorkBody agentId={agentId} block={block} thought={working ? thought : null} /> : undefined}
            bodyLabel="What the agent is doing now"
            flight={block === null ? undefined : { blockId: block.id, as: "leaves" }}
          />
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
