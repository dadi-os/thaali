import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { WorkBlock, WorkInFlight } from "../../../types/hath";
import { thoughtKey } from "../../../shared/hooks/useEvents";
import type { HeldThought } from "../../../shared/lib/thought";
import { StateView } from "../../../shared/states/ModuleState";
import { TextLink } from "../../../shared/ui/Button";
import { Arrive } from "./Arrive";
import { LiveThinking, WorkEntryList } from "./WorkEntries";
import { useThought, useWork } from "./useWork";

/** The most entry blocks the loading skeleton draws. */
const SKELETON_ENTRIES = 4;

/** The loading stand-in of an open block, shaped like it: a block per tool call it counted (at most {@link SKELETON_ENTRIES}). */
function WorkSkeleton({ block }: { block: WorkBlock }) {
  const entries = Math.min(SKELETON_ENTRIES, Math.max(1, block.tool_calls));
  return (
    <div className="flex flex-col gap-2.5 pt-1" aria-label="Loading work">
      {Array.from({ length: entries }, (_, index) => (
        <div key={index} className="flex flex-col gap-1.5 px-1.5">
          <span className="sk h-3 w-[30%]" />
          <span className="sk h-3 w-full" />
        </div>
      ))}
    </div>
  );
}

/**
 * The held thought after `/work` was read again: its `in_flight` is the model call out now (null drops what is held, which is how
 * a written step stops showing as live); a held thought of the same call that has streamed further than the read is kept.
 */
export function seedThought(held: HeldThought | null, inFlight: WorkInFlight | null): HeldThought | null {
  if (inFlight === null) {
    return null;
  }
  if (held !== null && held.step === inFlight.step && held.text.length >= inFlight.thinking.length) {
    return held;
  }
  return { step: inFlight.step, text: inFlight.thinking, startedAt: inFlight.started_at, at: inFlight.started_at, seq: 0 };
}

/** Props of {@link WorkTranscript}. */
export type WorkTranscriptProps = {
  agentId: string;
  block: WorkBlock;
};

/**
 * A work block's entries, or why they are not there: loading or failed. It opens on the newest entries; earlier ones load on
 * demand. While the block runs it stays live: `work_changed` reads it again (new entries fade in where they land), and the model
 * call in flight shows all of its thinking as it streams, seeded from the read's `in_flight`.
 */
export function WorkTranscript({ agentId, block }: WorkTranscriptProps) {
  const queryClient = useQueryClient();
  const work = useWork(agentId, block.id, true);
  const pages = work.data?.pages ?? [];
  const entries = [...pages].reverse().flatMap((page) => page.entries);
  const inFlight = pages[0]?.in_flight ?? null;
  const read = work.dataUpdatedAt;
  useEffect(() => {
    if (read === 0 || !block.running) {
      return;
    }
    queryClient.setQueryData<HeldThought | null>(thoughtKey(agentId), (held) => seedThought(held ?? null, inFlight));
  }, [read, block.running, agentId, inFlight, queryClient]);
  const held = useThought(agentId);
  const thinking = block.running ? held : null;
  if (work.error !== null && work.data === undefined) {
    return (
      <div className="pt-1">
        <StateView kind="error" compact title="Could not read this work" detail={work.error.message} onRetry={() => void work.refetch()} />
      </div>
    );
  }
  const turns = entries.some((entry) => entry.type === "turn");
  return (
    <Arrive ready={work.data !== undefined} skeleton={<WorkSkeleton block={block} />}>
      <div className="flex flex-col gap-3 pt-1">
        {work.hasNextPage ? (
          <TextLink className="self-center text-[12px]" disabled={work.isFetchingNextPage} onClick={() => void work.fetchNextPage()}>
            {work.isFetchingNextPage ? "Loading earlier work…" : "Show earlier work"}
          </TextLink>
        ) : null}
        {!turns && thinking === null ? <span className="px-1.5 text-[12.5px] text-ink-muted">{block.failed ? "It failed before it wrote anything." : "Nothing recorded yet."}</span> : null}
        {turns ? <WorkEntryList entries={entries} agentId={agentId} /> : null}
        <LiveThinking thought={thinking} />
      </div>
    </Arrive>
  );
}
