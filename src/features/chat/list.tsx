import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useQueryClient } from "@tanstack/react-query";
import { hath } from "../../shared/api";
import { AGENTS_QUERY_KEY } from "../../shared/hooks/useEvents";
import { ConversationRow } from "../../shared/components/Thread/ConversationRow";
import type { SurfaceActionDeps } from "../../shared/components/Thread/actions";
import { ConfirmDialog } from "../../shared/overlay/ConfirmDialog";
import { dismissToast, getToasts, pushToast } from "../../contexts/toasts";
import { FADE, SPRING_REFLOW } from "../../shared/motion";
import { StateView } from "../../shared/states/ModuleState";
import { ScrollEdge } from "../../shared/ui/ScrollEdge";
import { Icon } from "../../shared/ui/Icon";
import { Skeleton } from "../../shared/ui/Skeleton";
import type { Conversation, HistoryStatus } from "../../contexts/chat";
import type { PresenceMap } from "../../contexts/presence";
import { NowSection } from "./NowGrid";
import { splitNow } from "./now";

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
  /** Each agent's icon key, by id. */
  icons: Record<string, string>;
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
 * The conversation list: a search over agent names, then Now (a tile for each agent that works, waits or holds unread
 * replies; there only while one does, with no heading), then everyone else, newest message first, as Khisso lists them: under
 * one "Idle N" heading while the grid is above them, with no heading at all when it is not (each row's time says when). An agent pins itself into
 * Now as it starts, waits or gets a reply (its row collapses while its tile grows in) and unpins back into its place the
 * same way; the search narrows both, and no agent is in both. Before the first load it holds skeleton rows in the rows' shape; a
 * failed first load or an empty list says so in the middle of the list; the rows stay, dimmed,
 * while the mesh is out of reach. The search and the router dock float as glass over the list,
 * which runs the full height beneath them: rows scroll under both and show through the glass.
 */
export function ConversationList({
  conversations,
  selectedAgentId,
  historyStatus,
  historyError,
  onRetry,
  presences,
  icons,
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
  const reduced = useReducedMotion() ?? false;
  const needle = query.trim().toLowerCase();
  const shown = needle ? conversations.filter((conv) => conv.agent_name.toLowerCase().includes(needle)) : conversations;
  const none = conversations.length === 0;
  const loading = none && (historyStatus === "idle" || historyStatus === "loading");
  const failed = none && historyStatus === "error";
  const state = loading ? "loading" : failed ? "failed" : none ? "none" : shown.length === 0 ? "no-match" : "rows";
  const { now: live, rest } = splitNow(shown, presences, unread);
  const actionsOf = (conv: Conversation): SurfaceActionDeps => ({
    unread: unread[conv.agent_id] ?? 0,
    stoppable: presences[conv.agent_id]?.state === "working" || presences[conv.agent_id]?.state === "waiting",
    onOpenInHath: () => navigate({ pathname: "/hath", search: `?agent=${conv.agent_id}` }),
    onStop: () => setStopping({ agentId: conv.agent_id, name: conv.agent_name }),
  });
  /** A row (or the Idle heading) pinning itself into Now or unpinning back: it collapses out of the list, or opens into its place, on the same spring as the grid. */
  const pin = {
    initial: { height: 0, opacity: 0 },
    animate: { height: "auto", opacity: 1 },
    exit: { height: 0, opacity: 0 },
    transition: reduced ? { duration: 0 } : SPRING_REFLOW,
  };
  /**
   * Stops the agent once Ankur confirmed: the dialog closes at once, a quiet "Stopping…" toast stands while Hath works, and the
   * outcome takes its place: "Stopped.", what Hath could not halt, or why the stop failed.
   */
  const stop = async (target: Stopping) => {
    setStopping(null);
    const key = `hath:stop:${target.agentId}`;
    const pendingKey = `${key}:pending`;
    pushToast({ key: pendingKey, tone: "info", module: "hath", title: `Stopping ${target.name}…` });
    const settle = (outcome: Parameters<typeof pushToast>[0]) => {
      const pending = getToasts().find((toast) => toast.key === pendingKey);
      if (pending !== undefined) dismissToast(pending.id);
      pushToast(outcome);
    };
    try {
      const result = await hath.stopAgent(target.agentId);
      await queryClient.invalidateQueries({ queryKey: AGENTS_QUERY_KEY });
      if (result.halt_failed.length === 0) {
        settle({ key, tone: "ok", module: "hath", title: `Stopped ${target.name}.`, body: "It stays stopped until you or another agent message it." });
      } else {
        settle({ key, tone: "error", persistent: true, module: "hath", title: `Stopped ${target.name}, but not every helper`, body: result.halt_failed.map((f) => `Could not halt ${f.task.replace(/^task\//, "")}: ${f.error}`).join("; ") });
      }
    } catch (failure) {
      settle({ key, tone: "error", persistent: true, module: "hath", title: `Could not stop ${target.name}`, body: failure instanceof Error ? failure.message : String(failure) });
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
        style={{ paddingTop: SEARCH_CLEAR_PX, paddingBottom: DOCK_CLEAR_PX }}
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
              <div className="flex flex-col px-1">
                <AnimatePresence initial={false}>
                  {live.length > 0 ? (
                    <NowSection
                      key="now"
                      tiles={live}
                      presences={presences}
                      unread={unread}
                      icons={icons}
                      selectedAgentId={selectedAgentId}
                      onOpen={onOpenAgent}
                      onShowDetails={onShowDetails}
                      actionsOf={actionsOf}
                    />
                  ) : null}
                  {live.length > 0 && rest.length > 0 ? (
                    <motion.div key="idle" {...pin} className="flex-none overflow-hidden">
                      <h2 className="m-0 flex items-baseline gap-1.5 px-3 pt-3 pb-1.5">
                        <span className="ui-label">Idle</span>
                        <span className="ui-label text-ink-faint tabular-nums">{rest.length}</span>
                      </h2>
                    </motion.div>
                  ) : null}
                  {rest.map((conv) => (
                    <motion.div key={conv.agent_id} {...pin} className="flex-none overflow-hidden pb-0.5">
                      <ConversationRow
                        conversation={conv}
                        icon={icons[conv.agent_id]}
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
