import { useMemo, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from "react";
import { useQueries } from "@tanstack/react-query";
import { isMeshOnline, nas } from "../../../../shared/api";
import { useConnection } from "../../../../shared/hooks/useConnection";
import { Tree as FileTree, type TreeRowData } from "../../../../shared/components/Tree";
import { Icon } from "../../../../shared/ui/Icon";
import type { ActionList } from "../../../../shared/interaction/actions";
import { useContextActions } from "../../../../shared/interaction/contextMenu";
import { pressLink } from "../../../../shared/interaction/linkDrag";
import { fileMarkdownLink } from "../../../../shared/lib/content/fileLink";
import { failureFacts } from "../../../../shared/states/failure";
import { Button } from "../../../../shared/ui/Button";
import type { NasFileEntry } from "../../../../types/nas";
import { listKey } from "../explorer/useFolder";
import { Loading, Notice } from "../Notice";
import { flatten, type Listing } from "./model";
import type { Session } from "./session";
import { useIde } from "./context";
import { GitMarkView } from "../git/GitMarkView";
import { withGhosts } from "../git/status";

/** One row's height: the tree is condensed, names with only indentation to set them apart. */
export const ROW = 24;

/** Props of {@link Tree}. */
export type TreeProps = {
  session: Session;
  /** Whether dotfiles are listed. */
  hidden: boolean;
  /** The actions on an entry (null is the tree's own space, so a folder can be made there), for the right-click menu. */
  actionsFor: (entry: NasFileEntry | null) => ActionList;
  /** A row was opened with Cmd or Ctrl held, or by the middle button: it goes to a tab of its own. */
  onOpenInTab: (entry: NasFileEntry) => void;
};

/**
 * The condensed file tree of an IDE tab: the root's folders and files by name, folders opened in place and listed on demand, one request each, answered from the cache the explorer and the live follow share.
 * Drawn by the shared Tree, which draws only the rows in view and follows the ARIA tree keys; a press opens a file or shows a folder
 * and opens it in place; Cmd-click opens it in a tab of its own; the right button offers the file actions.
 */
export function Tree({ session, hidden, actionsFor, onOpenInTab }: TreeProps) {
  const { git } = useIde();
  useSyncExternalStore(session.subscribe, session.snapshot);
  const { state: connection } = useConnection();
  const folders = [session.root, ...[...session.expanded].filter((path) => path.startsWith(`${session.root}/`))];
  const results = useQueries({
    queries: folders.map((path) => ({ queryKey: [...listKey(path), hidden], queryFn: ({ signal }: { signal: AbortSignal }) => nas.listFiles(path, hidden, signal), enabled: isMeshOnline(connection) })),
  });
  const stamp = results.map((result) => `${result.status}${result.dataUpdatedAt}`).join();
  const listings = useMemo(
    () => new Map<string, Listing>(folders.map((path, index) => [path, results[index]!.data !== undefined ? { state: "ready", entries: withGhosts(results[index]!.data!.entries, git?.ghosts.get(path)) } : results[index]!.isError ? { state: "error", message: failureFacts(results[index]!.error).message } : { state: "loading" }])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stamp, folders.join(), git],
  );
  const rows = useMemo(() => flatten(session.root, session.expanded, listings), [session.root, session.snapshot(), listings]);
  const byId = useMemo(() => new Map(rows.map((row) => [row.kind === "entry" ? row.path : `${row.kind}:${row.path}`, row])), [rows]);
  const treeData = useMemo<TreeRowData[]>(
    () =>
      rows.map((row): TreeRowData => {
        if (row.kind === "entry") {
          const folder = row.entry.kind === "folder";
          const mark = folder ? git?.folders.get(row.path) : git?.files.get(row.path);
          const unsaved = session.docs.get(row.path)?.dirty === true;
          return {
            id: row.path,
            depth: row.depth,
            label: row.entry.name,
            icon: <Icon name={folder ? (row.open ? "folderOpen" : "folder") : "doc"} size={14} />,
            expandable: folder,
            open: row.open,
            selected: session.current === row.path,
            trailing:
              mark === undefined && !unsaved ? undefined : (
                <>
                  {mark === undefined ? null : <GitMarkView mark={mark} folder={folder} />}
                  {unsaved ? <span aria-label="Unsaved" className="dot size-1.5 flex-none" style={{ background: "var(--due-ink)" }} /> : null}
                </>
              ),
          };
        }
        return { id: `${row.kind}:${row.path}`, depth: row.depth, kind: row.kind, onRetry: row.kind === "error" ? () => void refetchOf(row.path) : undefined };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, git, session.snapshot()],
  );
  const refetchOf = (path: string) => results[folders.indexOf(path)]?.refetch();
  const context = useContextActions((target) => {
    const row = target.closest("[data-path]");
    const path = row?.getAttribute("data-path");
    const entry = rows.find((candidate) => candidate.kind === "entry" && candidate.path === path);
    return actionsFor(entry?.kind === "entry" ? entry.entry : null);
  });

  const press = (id: string, event: MouseEvent | KeyboardEvent) => {
    const row = byId.get(id);
    if (row === undefined || row.kind !== "entry") {
      return;
    }
    if (event.metaKey || event.ctrlKey) {
      onOpenInTab(row.entry);
      return;
    }
    if (row.entry.kind === "folder") {
      session.toggle(row.path, !(row.open && session.current === row.path));
    }
    session.show(row.path);
  };

  const root = listings.get(session.root);
  if (!isMeshOnline(connection) && root?.state !== "ready") {
    return <Notice title="dadi is unreachable" detail="The tree lists when this computer is back on the network." />;
  }
  if (root?.state === "error") {
    return (
      <Notice tone="error" title="This folder didn’t list" detail={root.message}>
        <Button tone="sage" size="md" pill onClick={() => void refetchOf(session.root)}>
          Retry
        </Button>
      </Notice>
    );
  }
  if (root === undefined || root.state === "loading") {
    return <Loading label="Listing the folder" />;
  }

  return (
    <FileTree
      virtual
      label="Files"
      rowHeight={ROW}
      rows={treeData}
      activeId={session.current}
      containerProps={context}
      onActivate={press}
      onToggle={(id, open) => session.toggle(id, open)}
      rowProps={(row) => {
        const entry = byId.get(row.id);
        return entry?.kind === "entry"
          ? {
              "data-path": entry.path,
              onPointerDown: (event) => pressLink(event, { label: entry.entry.name, markdown: fileMarkdownLink(entry.path, entry.entry.kind === "folder") }),
              onAuxClick: (event) => event.button === 1 && onOpenInTab(entry.entry),
            }
          : undefined;
      }}
    />
  );
}
