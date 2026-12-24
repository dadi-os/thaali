import { useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useQueryClient } from "@tanstack/react-query";
import { hath } from "../../shared/api";
import { AGENTS_QUERY_KEY } from "../../shared/hooks/useEvents";
import { ConversationRow } from "../../shared/components/Thread/ConversationRow";
import type { SurfaceActionDeps } from "../../shared/components/Thread/actions";
import { ConfirmDialog } from "../../shared/overlay/ConfirmDialog";
import { pushToast } from "../../contexts/toasts";
import { note } from "../../contexts/note";
import { FADE, SPRING_REFLOW } from "../../shared/motion";
import { StateView } from "../../shared/states/ModuleState";
import { ScrollEdge } from "../../shared/ui/ScrollEdge";
import { Icon } from "../../shared/ui/Icon";
import { Skeleton } from "../../shared/ui/Skeleton";
import type { Conversation, HistoryStatus } from "../../contexts/chat";
import type { PresenceMap } from "../../contexts/presence";
import type { ToolsInUse } from "../agents/sessions";
import { byRecency } from "./now";

/** The rail width from which a row shows two lines of its last message. */
export const WIDE_ROW_PX = 440;

/** Room the rows keep clear of the floating search above them and the dock below, so the first and last rows can scroll fully into view. */
const SEARCH_CLEAR_PX = 68;
const DOCK_CLEAR_PX = 96;

/** Room the scroll-edge effect takes beyond them, so rows dissolve before they reach the glass. */
const EDGE_REACH_PX = 20;

export type ConversationListProps = {
  /** Thread-agent conversations, newest first. */
  conversations: Conversation[];
  /** Highlighted thread, if any. */
  selectedAgentId: string | null;
  historyStatus: HistoryStatus;
  historyError: string | null;
  /** Reload the conversations after a failed load. */
  onRetry: () => void;
  /** What each agent is doing: the ones that work or wait are in Now, with Hath's activity. */
  presences: PresenceMap;
  /** The tools each agent is using now, by agent id. */
  tools: Record<string, ToolsInUse>;
  /** Messages to you held while you were busy, per agent. */
  unread: Record<string, number>;
  /** The mesh is out of reach: the last answers stay, dimmed. */
  offline: boolean;
  /** Rows show two lines of their last message. */
  wide: boolean;
  /** Reference instant in ms since epoch. */
  now: number;
  onOpenAgent: (agentId: string) => void;
  /** Open an agent's details popover beside `anchor`. */
  onShowDetails: (agentId: string, anchor: DOMRect) => void;
  onDismissKeyboard: () => void;
};

/** The agent Stop is being asked about, and the state of that ask. */
type Stopping = { agentId: string; name: string };

/**
 * The conversation list: a search over agent names, then every agent in one list, newest message first (unread agents keep their
 * place: nothing pins). Each row is the name, the last message and a time; a row with unread messages reads heavier, its message in full
 * ink and a count bubble where the time would be. An agent that works or waits carries a status mark before its name and its activity,
 * or what it waits on, in place of its last message. Rows glide to their places as messages arrive and open or close on the reflow
 * spring (at once under reduced motion). Before the first load it holds skeleton rows in the rows' shape; a failed first load or an
 * empty list says so in the middle of the list; the rows stay, dimmed, while the mesh is out of reach. The search and the router dock
 * float as glass over the list, which runs the full height beneath them: rows scroll under both and show through the glass.
 */
export function ConversationList({
  conversations,
  selectedAgentId,
  historyStatus,
  historyError,
  onRetry,
  presences,
  tools,
  unread,
  offline,
  wide,
  now,
  onOpenAgent,
  onShowDetails,
  onDismissKeyboard,
}: ConversationListProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [stopping, setStopping] = useState<Stopping | null>(null);
  /** The agents a confirmed stop is still working on. */
  const [halting, setHalting] = useState<ReadonlySet<string>>(new Set());
  const reduced = useReducedMotion() ?? false;
  const needle = query.trim().toLowerCase();
  const shown = needle ? conversations.filter((conv) => conv.agent_name.toLowerCase().includes(needle)) : conversations;
  const none = conversations.length === 0;
  const loading = none && (historyStatus === "idle" || historyStatus === "loading");
  const failed = none && historyStatus === "error";
  const state = loading ? "loading" : failed ? "failed" : none ? "none" : shown.length === 0 ? "no-match" : "rows";
  const rest = byRecency(shown);
  const actionsOf = (conv: Conversation): SurfaceActionDeps => ({
    unread: unread[conv.agent_id] ?? 0,
    stoppable: presences[conv.agent_id]?.state === "working" || presences[conv.agent_id]?.state === "waiting",
    onOpenInHath: () => navigate({ pathname: "/hath", search: `?agent=${conv.agent_id}` }),
    onStop: () => setStopping({ agentId: conv.agent_id, name: conv.agent_name }),
  });
  /** Arrow keys, Home and End move focus between the rows; Tab still visits each. */
  const onListKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowUp", "ArrowDown", "Home", "End"];
    if (!keys.includes(event.key)) {
      return;
    }
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(".rail-row")];
    const at = buttons.findIndex((b) => b === document.activeElement);
    if (at < 0) {
      return;
    }
    event.preventDefault();
    const to = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : Math.max(0, Math.min(buttons.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)));
    buttons[to]?.focus({ focusVisible: true });
  };
  /** A row pinning itself or unpinning back: it collapses out of the list, or opens into its place, on the same spring as the grid. */
  const pin = {
    initial: { height: 0, opacity: 0 },
    animate: { height: "auto", opacity: 1 },
    exit: { height: 0, opacity: 0 },
    transition: reduced ? { duration: 0 } : SPRING_REFLOW,
  };
  /**
   * Stops the agent once Ankur confirmed: the dialog closes at once and the agent's row reads "Stopping…" while Hath works. A stop
   * that went through says so quietly; what Hath could not halt, or why the stop failed, toasts and stays.
   */
  const stop = async (target: Stopping) => {
    setStopping(null);
    const key = `hath:stop:${target.agentId}`;
    setHalting((held) => new Set(held).add(target.agentId));
    try {
      const result = await hath.stopAgent(target.agentId);
      await queryClient.invalidateQueries({ queryKey: AGENTS_QUERY_KEY });
      if (result.halt_failed.length === 0) {
        note(`Stopped ${target.name}`);
      } else {
        pushToast({ key, tone: "error", persistent: true, module: "hath", title: `Stopped ${target.name}, but not every helper`, body: result.halt_failed.map((f) => `Could not halt ${f.task.replace(/^task\//, "")}: ${f.error}`).join("; ") });
      }
    } catch (failure) {
      pushToast({ key, tone: "error", persistent: true, module: "hath", title: `Could not stop ${target.name}`, body: failure instanceof Error ? failure.message : String(failure) });
    } finally {
      setHalting((held) => new Set([...held].filter((agentId) => agentId !== target.agentId)));
    }
  };

  return (
    <div className="relative min-h-0 flex-1">
      <ScrollEdge edge="top" size={SEARCH_CLEAR_PX + EDGE_REACH_PX} />
      <ScrollEdge edge="bottom" size={DOCK_CLEAR_PX + EDGE_REACH_PX} />
      <div className="absolute inset-x-0 top-0 z-10 px-3.5 pt-3.5">
        <label className="search-field">
          <Icon name="search" size={15} />
          <input
            type="search"
            className="sfi"
            placeholder="Search agents"
            aria-label="Search agents"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
              } else if (e.key === "Enter" && shown.length === 1) {
                onOpenAgent(shown[0]!.agent_id);
              }
            }}
          />
        </label>
      </div>
      <motion.div
        layoutScroll
        data-edge-fade="off"
        className={`scroll absolute inset-0 flex flex-col overflow-y-auto ${offline ? "opacity-[.62] saturate-[.7]" : ""}`}
        onClick={onDismissKeyboard}
        style={{ paddingTop: SEARCH_CLEAR_PX + EDGE_REACH_PX, paddingBottom: DOCK_CLEAR_PX + EDGE_REACH_PX }}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={state} {...FADE} className="flex min-h-full flex-none flex-col">
            {state === "loading" ? (
              <div role="status" aria-label="Loading conversations" className="flex flex-col gap-1 px-1">
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="flex flex-col gap-2 px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <Skeleton width={`${48 + ((i * 17) % 30)}%`} height={15} />
                      <Skeleton width={44} height={12} style={{ marginLeft: "auto" }} />
                    </div>
                    <Skeleton width={`${62 + ((i * 11) % 28)}%`} height={12} />
                  </div>
                ))}
              </div>
            ) : state === "failed" ? (
              <div className="flex min-h-[300px] flex-1 items-center justify-center px-5">
                <StateView kind="error" title="Can’t load conversations" detail={historyError ?? undefined} onRetry={onRetry} />
              </div>
            ) : state === "none" ? (
              <div className="flex min-h-[300px] flex-1 items-center justify-center px-5">
                <StateView kind="empty" title="No conversations yet" detail="Talk to Dadi to start one." />
              </div>
            ) : state === "no-match" ? (
              <div className="flex min-h-[300px] flex-1 items-center justify-center px-5">
                <StateView kind="empty" title="No agent matches" detail={`Nothing is called “${query.trim()}”.`} />
              </div>
            ) : (
              <div className="flex flex-col px-1" onKeyDown={onListKeys}>
                <AnimatePresence initial={false}>
                  {rest.map((conv) => (
                    <motion.div key={conv.agent_id} layout="position" {...pin} className="flex-none overflow-hidden pb-0.5">
                      <ConversationRow
                        conversation={conv}
                        presence={presences[conv.agent_id]}
                        tools={tools[conv.agent_id]}
                        halting={halting.has(conv.agent_id)}
                        unread={unread[conv.agent_id] ?? 0}
                        selected={conv.agent_id === selectedAgentId}
                        wide={wide}
                        now={now}
                        onOpen={() => onOpenAgent(conv.agent_id)}
                        onShowDetails={(anchor) => onShowDetails(conv.agent_id, anchor)}
                        actions={actionsOf(conv)}
                      />
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </motion.div>
      <ConfirmDialog
        open={stopping !== null}
        title={`Stop ${stopping?.name ?? ""}?`}
        detail="Ends its work and its helper tasks."
        confirmLabel="Stop"
        icon="power"
        scoped={false}
        onCancel={() => setStopping(null)}
        onConfirm={() => stopping !== null && void stop(stopping)}
      />
    </div>
  );
}
