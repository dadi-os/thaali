import { useMemo, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from "react";
import { useQueries } from "@tanstack/react-query";
import { isMeshOnline, nas } from "../../../../shared/api";
import { useConnection } from "../../../../shared/hooks/useConnection";
import { Tree as FileTree, type TreeRowData } from "../../../../shared/components/Tree";
import { Icon } from "../../../../shared/ui/Icon";
import type { ActionList } from "../../../../shared/interaction/actions";
import { useContextActions } from "../../../../shared/interaction/contextMenu";
import { dragProps } from "../../../../shared/interaction/drag";
import { parentPath } from "../../../../shared/lib/content/fileLink";
import { besideDropKey, carriedFile, folderDropKey } from "../fileDrag";
import { UploadRow } from "./UploadRow";
import { failureFacts } from "../../../../shared/states/failure";
import { Button } from "../../../../shared/ui/Button";
import type { NasFileEntry } from "../../../../types/nas";
import { listKey } from "../explorer/useFolder";
import { Loading, Notice } from "../Notice";
import { InlineName } from "../../../../shared/ui/InlineName";
import { UndoRow } from "../../../../shared/ui/UndoRow";
import { flatten, freeName, type Listing } from "./model";
import type { Session } from "./session";
import { useIde } from "./context";
import { GitMarkView } from "../git/GitMarkView";
import { withGhosts } from "../git/status";

/** One row's height. */
export const ROW = 30;

/** The id of the row something new is named in. */
const DRAFT = "draft:new";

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
 * The file tree of an IDE tab: the root's folders and files by name, folders opened in place and listed on demand, one request each, answered from the cache the explorer and the live follow share.
 * Drawn by the shared Tree, which draws only the rows in view and follows the ARIA tree keys; a press
 * selects a row (and folds or unfolds a folder), a double press or Enter moves the tab there: into the folder, which becomes the root, or to the file; Cmd-click opens it in a tab of its own; the right button offers the file actions.
 */
export function Tree({ session, hidden, actionsFor, onOpenInTab }: TreeProps) {
  const { git, naming: name, uploads } = useIde();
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
  const naming = session.naming;
  const draftIn = naming?.kind === "create" ? naming.folder : null;
  const gone = session.gone;
  const rows = useMemo(() => flatten(session.root, session.expanded, listings, draftIn, gone, session.uploads), [session.root, session.snapshot(), listings, draftIn, gone]);
  const namesIn = (folder: string) => {
    const listing = listings.get(folder);
    return new Set(listing?.state === "ready" ? listing.entries.map((one) => one.name) : []);
  };
  /** Why a name cannot be kept in `folder` (`self` is the entry being renamed, whose own name is free), said before the box is asked. */
  const refusal = (folder: string, self: string | null) => (typed: string) =>
    typed.includes("/") ? "A name can’t contain a slash." : typed !== self && namesIn(folder).has(typed) ? `There is already something named “${typed}” here.` : null;
  const byId = useMemo(() => new Map(rows.map((row) => [row.kind === "entry" ? row.path : `${row.kind}:${row.path}`, row])), [rows]);
  const treeData = useMemo<TreeRowData[]>(
    () =>
      rows.map((row): TreeRowData => {
        if (row.kind === "entry") {
          const folder = row.entry.kind === "folder";
          const mark = folder ? git?.folders.get(row.path) : git?.files.get(row.path);
          const unsaved = session.docs.get(row.path)?.dirty === true;
          const renaming = naming?.kind === "rename" && naming.at === "tree" && naming.entry.path === row.path;
          return {
            id: row.path,
            depth: row.depth,
            label: renaming ? (
              <InlineName key={row.path} value={row.entry.name} label={folder ? "Folder name" : "File name"} select={folder ? "all" : "stem"} validate={refusal(parentPath(row.path), row.entry.name)} onSubmit={name.submit} onCancel={name.cancel} />
            ) : (
              row.entry.name
            ),
            icon: <Icon name={folder ? (row.open ? "folderOpen" : "folder") : "doc"} size={14} />,
            expandable: folder,
            open: row.open,
            selected: session.selected === row.path,
            trailing:
              mark === undefined && !unsaved ? undefined : (
                <>
                  {mark === undefined ? null : <GitMarkView mark={mark} folder={folder} />}
                  {unsaved ? <span aria-label="Unsaved" className="dot size-1.5 flex-none" style={{ background: "var(--due-ink)" }} /> : null}
                </>
              ),
          };
        }
        if (row.kind === "draft" && naming?.kind === "create") {
          const folder = naming.type === "folder";
          return {
            id: DRAFT,
            depth: row.depth,
            icon: <Icon name={folder ? "folder" : "doc"} size={14} />,
            label: <InlineName create value={freeName(folder ? "New folder" : "untitled", namesIn(row.path))} label={folder ? "New folder’s name" : "New file’s name"} validate={refusal(row.path, null)} onSubmit={name.submit} onCancel={name.cancel} />,
          };
        }
        const arriving = row.kind === "upload" ? session.uploads.find((one) => one.id === row.path) : undefined;
        if (arriving !== undefined) {
          return { id: `upload:${row.path}`, depth: row.depth, kind: "custom", body: <UploadRow upload={arriving} onRetry={() => uploads.retry(arriving.id)} onDismiss={() => uploads.dismiss(arriving.id)} /> };
        }
        if (row.kind === "gone" && gone !== null) {
          return { id: `gone:${row.path}`, depth: row.depth, kind: "custom", body: <UndoRow key={gone.text} entry={gone.entry} text={gone.text} onGone={() => session.gone === gone && session.setGone(null)} /> };
        }
        return { id: `${row.kind}:${row.path}`, depth: row.depth, kind: row.kind === "draft" || row.kind === "gone" || row.kind === "upload" ? "empty" : row.kind, onRetry: row.kind === "error" ? () => void refetchOf(row.path) : undefined };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, git, session.snapshot(), listings],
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
    if (!("detail" in event) || event.detail === 2) {
      if (row.entry.kind === "folder") session.enter(row.path);
      else session.choose(row.path);
      return;
    }
    if (event.detail > 2) {
      return;
    }
    if (row.entry.kind === "folder") {
      session.toggle(row.path, !(row.open && session.selected === row.path));
    }
    session.select(row.path);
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
      text="text-[13.5px]"
      rows={treeData}
      activeId={draftIn !== null ? DRAFT : naming?.kind === "rename" && naming.at === "tree" ? naming.entry.path : session.selected}
      containerProps={{ ...context, "data-drop": folderDropKey(session.root) }}
      onActivate={press}
      onToggle={(id, open) => session.toggle(id, open)}
      rowProps={(row) => {
        const entry = byId.get(row.id);
        return entry?.kind === "entry"
          ? {
              "data-path": entry.path,
              className: session.landed === entry.path ? "landed" : undefined,
              ...dragProps(carriedFile(entry.path, entry.entry.kind === "folder", entry.entry)),
              "data-drop": entry.entry.kind === "folder" ? folderDropKey(entry.path) : besideDropKey(parentPath(entry.path)),
              onAuxClick: (event) => event.button === 1 && onOpenInTab(entry.entry),
            }
          : undefined;
      }}
    />
  );
}
