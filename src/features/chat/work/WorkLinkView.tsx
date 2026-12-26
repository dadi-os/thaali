import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { openAgent } from "../../../contexts/chat";
import { isMeshOnline, nas } from "../../../shared/api";
import { FileLink } from "../../../shared/components/Files/FileLink";
import { ChatLink } from "../../../shared/components/Markdown/ChatLink";
import { TabLink } from "../../../shared/components/Markdown/TabLink";
import { useConnection } from "../../../shared/hooks/useConnection";
import { agentsQueryOptions } from "../../../shared/hooks/useEvents";
import { baseName, fileHref } from "../../../shared/lib/content/fileLink";
import { TAB_SCHEME } from "../../../shared/lib/content/tabLink";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { Icon } from "../../../shared/ui/Icon";
import { useOpenTask } from "../../agents/openTask";
import { WEB_TREE_KEY } from "../../web/data/keys";
import type { WorkLink } from "./links";
import { tabTitle } from "../../web/tree";

/** The ids of the agents Hath lists, as the views that fetch them hold them; empty until one has. This never fetches. */
export function useAgentIds(): ReadonlySet<string> {
  const { data } = useQuery({ ...agentsQueryOptions, enabled: false, select: (agents) => new Set(agents.map((agent) => agent.id)) });
  return data ?? EMPTY;
}
const EMPTY: ReadonlySet<string> = new Set();

/** Props of {@link WorkLinkView}. */
export type WorkLinkViewProps = {
  link: WorkLink;
  /** The link's words; left out, it is named for what it opens (the tab's title, the file's name, the agent's id, "Terminal"). */
  label?: ReactNode;
};

/**
 * One reference in an agent's work as a link, in the one link style of chat text (a sage word, a line drawn under it on hover,
 * never a raw address). A tab and a file are the same links a message carries (favicon or file glyph, "Tab closed" and
 * "File removed" when gone); a helper task opens its live view (a browser run's or a terminal's tab); an agent opens its
 * thread; a public page opens outside the app.
 */
export function WorkLinkView({ link, label }: WorkLinkViewProps) {
  if (link.kind === "tab") {
    return <TabName id={link.id} label={label} />;
  }
  if (link.kind === "file") {
    return <FileLink href={fileHref(link.path, false)}>{label ?? baseName(link.path)}</FileLink>;
  }
  if (link.kind === "web") {
    return <ChatLink href={link.url}>{label ?? link.url}</ChatLink>;
  }
  if (link.kind === "agent") {
    return (
      <Tooltip content="Open thread" className="inline!">
        <button type="button" className="chat-link inline text-left" onClick={() => openAgent(link.agentId)}>
          {label ?? link.agentId}
        </button>
      </Tooltip>
    );
  }
  return <TaskLink address={link.address} label={label} />;
}

function TabName({ id, label }: { id: string; label: ReactNode }) {
  const { state: connection } = useConnection();
  const tree = useQuery({ queryKey: WEB_TREE_KEY, queryFn: () => nas.web.tree(), enabled: label === undefined && isMeshOnline(connection) });
  const tab = tree.data?.tabs.find((candidate) => candidate.id === id);
  return <TabLink href={`${TAB_SCHEME}${encodeURIComponent(id)}`}>{label ?? (tab === undefined ? "Tab" : tabTitle(tab))}</TabLink>;
}

function TaskLink({ address, label }: { address: string; label: ReactNode }) {
  const openTask = useOpenTask();
  const browser = address.startsWith("task/browser/");
  return (
    <Tooltip content={browser ? "Open tab" : "Open terminal"} className="inline!">
      <button type="button" className="chat-link inline text-left" onClick={() => openTask(address)}>
        <span className="chat-link__glyph">
          <Icon name={browser ? "browser" : "terminal"} size={13} />
        </span>
        {label ?? (browser ? "Browser" : "Terminal")}
      </button>
    </Tooltip>
  );
}
