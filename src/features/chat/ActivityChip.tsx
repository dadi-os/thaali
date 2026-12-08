import { useRef } from "react";
import type { AgentPresence, PresenceState, WorkBlock } from "../../types/hath";
import { AnimatePresence, motion } from "motion/react";
import { UsageBreakdown } from "./work/UsageBreakdown";
import { WorkBody } from "./work/WorkBody";
import { useLanded } from "./work/flight";
import { WorkPill } from "./work/WorkPill";
import { useThought } from "./work/useThread";
import { StatusDetail } from "./work/StatusDetail";

export type ActivityChipProps = {
  /** The open agent's presence state; undefined until the agent is listed. */
  state: PresenceState | undefined;
  /** Hath's presence for the agent: the pill opens onto what it says (activity, how long, what it waits on) even before a block exists. */
  presence?: AgentPresence;
  /** The open agent's id, whose thought in flight the expansion shows. */
  agentId: string;
  /** The block the agent is working in now (from `/thread`); null when it is idle, waiting, or the thread is not read yet. With one, the pill opens. */
  block: WorkBlock | null;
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
export function ActivityChip({ state, presence, agentId, block }: ActivityChipProps) {
  const carried = useRef<string | undefined>(undefined);
  const active = activityLabel(state);
  carried.current = active === null ? undefined : (block?.id ?? carried.current);
  const landed = useLanded(carried.current);
  const label = landed && block === null ? null : active;
  const working = state === "working";
  const thought = useThought(agentId);
  return (
    <AnimatePresence initial={false}>
      {label ? (
        <motion.div key="activity-chip" className="pointer-events-auto" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0 } }} transition={{ duration: 0.28 }}>
          <WorkPill
            kind={working ? "working" : "waiting"}
            label={label}
            grow="up"
            follow
            tooltip={working && block !== null ? <UsageBreakdown usage={block.usage} toolCalls={block.tool_calls} /> : undefined}
            body={
              presence === undefined && block === null ? undefined : (
                <>
                  {presence === undefined ? null : <StatusDetail presence={presence} divided={working && block !== null} />}
                  {working && block !== null ? <WorkBody agentId={agentId} block={block} thought={thought} /> : null}
                </>
              )
            }
            bodyLabel="What the agent is doing now"
            flight={block === null ? undefined : { blockId: block.id, as: "leaves" }}
          />
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
