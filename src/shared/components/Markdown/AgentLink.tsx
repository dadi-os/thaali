import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { openAgent } from "../../../contexts/chat";
import { isMeshOnline } from "../../api";
import { useConnection } from "../../hooks/useConnection";
import { agentsQueryOptions } from "../../hooks/useEvents";
import { parseAgentHref } from "../../lib/content/agentLink";
import type { AgentRecord } from "../../../types/hath";

/** Props of {@link AgentLink}. */
export type AgentLinkProps = {
  /** The link target as written: an `agent://<id>` URL. */
  href: string;
  /** The link's text as parsed. */
  children?: ReactNode;
};

/** What an agent link shows for the agent it names: the agent, `retired` when Hath lists it but it is no longer active, `unknown` when Hath lists agents and not this one; null while the list is unknown. */
export function agentVerdict(agents: readonly AgentRecord[] | undefined, id: string): AgentRecord | "retired" | "unknown" | null {
  if (agents === undefined) {
    return null;
  }
  const agent = agents.find((candidate) => candidate.id === id);
  return agent === undefined ? "unknown" : agent.active ? agent : "retired";
}

/**
 * A link to an agent, in a message: its name in the link style, and a press opens that agent's thread. It reads Hath's agent list, which the rail keeps current; an agent that is retired or that Hath does
 * not know shows its name struck through with the reason ("Agent retired", "Agent not found") and does nothing. A target that is not an `agent://` id is plain text.
 */
export function AgentLink({ href, children }: AgentLinkProps) {
  const id = parseAgentHref(href);
  return id === null ? <span>{children}</span> : <AgentChip id={id} label={children} />;
}

function AgentChip({ id, label }: { id: string; label: ReactNode }) {
  const { state: connection } = useConnection();
  const agents = useQuery({ ...agentsQueryOptions, enabled: isMeshOnline(connection) });
  const verdict = agentVerdict(agents.data, id);
  const gone = verdict === "retired" || verdict === "unknown";
  return (
    <button type="button" disabled={gone} onClick={() => openAgent(id)} className="chat-link inline text-left">
      <span className={gone ? "line-through opacity-70" : undefined}>{label}</span>
      {gone ? <span className="ml-1.5 text-[0.85em] text-ink-muted">{verdict === "retired" ? "Agent retired" : "Agent not found"}</span> : null}
    </button>
  );
}
