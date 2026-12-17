import { AnimatePresence, motion } from "motion/react";
import { TaskView } from "../../shared/components/Task/TaskView";
import { RISE } from "../../shared/motion";
import type { PinnedTask } from "../agents/sessions";

export type HostPinProps = {
  /** The open agent: a different agent starts a fresh pin, so the old one is gone in that frame instead of leaving. */
  agentId: string | null;
  /** The agent's newest working browser run, or null when it has none. */
  browser: PinnedTask | null;
  /** The agent's newest live terminal task, or null when it has none. */
  terminal: PinnedTask | null;
  /** How far below the thread's top edge it floats: the header's height, which already ends in the 12 px the sidebar keeps between its parts, so the card adds none of its own. */
  top: number;
};

/**
 * The agent's live browser and live terminal floating over the top of its open thread, each drawn by the shared
 * {@link TaskView} so they look and open exactly as they do in the agent sheet and on the System page. A click opens a browser run's tab in the page region, or a terminal's takeover.
 * It is an overlay, not part of the thread: appearing, leaving or changing size moves nothing in the messages, which pass under
 * it; only its cards take the pointer.
 */
export function HostPin({ agentId, browser, terminal, top }: HostPinProps) {
  const pinned = [
    browser === null ? null : { ...browser, kind: "browser" as const },
    terminal === null ? null : { ...terminal, kind: "terminal" as const },
  ].filter((entry) => entry !== null);
  return (
    <div key={agentId} className="pointer-events-none absolute inset-x-0 z-20 flex flex-col gap-2 px-3" style={{ top }}>
      <AnimatePresence initial={false}>
        {pinned.map((entry) => (
          <motion.div key={entry.task} {...RISE} className="host-pin pointer-events-auto">
            <TaskView task={entry.task} kind={entry.kind} resource={entry.resource} caption={entry.caption} />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
