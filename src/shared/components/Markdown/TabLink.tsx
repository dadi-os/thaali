import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { setOpenTab } from "../../../contexts/webTab";
import { WEB_TREE_KEY } from "../../../features/web/data/keys";
import { isMeshOnline, nas } from "../../api";
import { useConnection } from "../../hooks/useConnection";
import { parseTabHref } from "../../lib/content/tabLink";
import { Icon, type IconName } from "../../ui/Icon";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

/** Props of {@link TabLink}. */
export type TabLinkProps = {
  /** The link target as written: a `tab://<id>` URL. */
  href: string;
  /** The link's text as parsed. */
  children?: ReactNode;
};

/** What a tab link shows for the tab it names: the tab, or `gone` once the tree is known and does not hold it; null while the tree is unknown. */
export function tabVerdict(tree: NasWebTree | undefined, id: string): NasWebTab | "gone" | null {
  if (tree === undefined) {
    return null;
  }
  const tab = tree.tabs.find((candidate) => candidate.id === id);
  return tab === undefined || tab.kind === "unsupported" ? "gone" : tab;
}

/**
 * A link to a tab of any kind, in a message: a page's favicon, or the glyph of a file, folder or terminal, before its title in the link style, as a file link shows its file. A press opens the tab over the page the app is on
 * (a frozen tab wakes on the first press inside it; Ankur's clicks and keys reach an agent's page while no helper works in it). It reads Nas's browsing tree, which
 * the sidebar keeps current; a tab that is not in it shows its title struck through with "Tab closed" and does nothing. A target that is not a `tab://` id is plain text.
 */
export function TabLink({ href, children }: TabLinkProps) {
  const id = parseTabHref(href);
  return id === null ? <span>{children}</span> : <TabChip id={id} label={children} />;
}

function glyphOf(tab: NasWebTab | null): IconName {
  if (tab?.kind === "terminal") {
    return "terminal";
  }
  if (tab?.kind === "file") {
    return tab.path?.endsWith("/") ? "folder" : "doc";
  }
  return "globe";
}

function TabChip({ id, label }: { id: string; label: ReactNode }) {
  const { state: connection } = useConnection();
  const tree = useQuery({ queryKey: WEB_TREE_KEY, queryFn: () => nas.web.tree(), enabled: isMeshOnline(connection) });
  const verdict = tabVerdict(tree.data, id);
  const gone = verdict === "gone";
  const tab = verdict === null || gone ? null : verdict;
  return (
    <button type="button" disabled={gone} onClick={() => setOpenTab(id)} className="chat-link inline text-left" title={tab?.url}>
      {tab?.favicon_url === undefined || tab.kind === "file" || tab.kind === "terminal" ? (
        <span className="chat-link__glyph">
          <Icon name={glyphOf(tab)} size={13} />
        </span>
      ) : (
        <img src={nas.web.faviconUrl(tab.favicon_url)} alt="" width={14} height={14} className={tab.state === "live" ? "chat-link__icon" : "chat-link__icon opacity-50"} />
      )}
      <span className={gone ? "line-through opacity-70" : undefined}>{label}</span>
      {gone ? <span className="ml-1.5 text-[0.85em] text-ink-muted">Tab closed</span> : null}
    </button>
  );
}
