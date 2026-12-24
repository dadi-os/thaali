/** The scheme a link to an agent's thread carries: `agent://<id>`. */
export const AGENT_SCHEME = "agent://";

/** The `agent://` link target for the agent `id`. */
export function agentHref(id: string): string {
  return `${AGENT_SCHEME}${encodeURIComponent(id)}`;
}

/**
 * Parse a link target of the form `agent://<id>`.
 * @returns the agent id, or null for anything else (an empty id, a path, or another scheme)
 */
export function parseAgentHref(href: string): string | null {
  if (!href.startsWith(AGENT_SCHEME)) {
    return null;
  }
  let id: string;
  try {
    id = decodeURIComponent(href.slice(AGENT_SCHEME.length));
  } catch {
    return null;
  }
  return id === "" || /[/?#\s]/.test(id) ? null : id;
}
