import { useEffect, useMemo, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from "react";
import { useQueries } from "@tanstack/react-query";
import { isMeshOnline, nas } from "../../../../shared/api";
import { useConnection } from "../../../../shared/hooks/useConnection";
import { useSize } from "../../../../shared/hooks/useSize";
import type { ActionList } from "../../../../shared/interaction/actions";
import { useContextActions } from "../../../../shared/interaction/contextMenu";
import { pressLink } from "../../../../shared/interaction/linkDrag";
import { fileMarkdownLink } from "../../../../shared/lib/content/fileLink";
import { failureFacts } from "../../../../shared/states/failure";
import { Button } from "../../../../shared/ui/Button";
import type { NasFileEntry } from "../../../../types/nas";
import { listKey } from "../explorer/useFolder";
import { Loading, Notice } from "../Notice";
import { flatten, treeKey, windowOf, type Listing, type TreeRow } from "./model";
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
 * Only the rows in view are drawn, so a folder of thousands costs the same as one of ten. It follows the ARIA tree keys (arrows, Right and Left to open and close, Home, End, Enter); a press opens a file or shows a folder
 * and opens it in place; Cmd-click opens it in a tab of its own; the right button offers the file actions.
 */
export function Tree({ session, hidden, actionsFor, onOpenInTab }: TreeProps) {
  const { git } = useIde();
  useSyncExternalStore(session.subscribe, session.snapshot);
  const { state: connection } = useConnection();
  const [scroller, size] = useSize<HTMLDivElement>();
  const [top, setTop] = useState(0);
  const [place, setPlace] = useState<string>(session.current);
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
  const refetchOf = (path: string) => results[folders.indexOf(path)]?.refetch();
  const at = rows.findIndex((row) => row.kind === "entry" && row.path === place);
  const { from, to } = windowOf(top, size.height, ROW, rows.length);
  const context = useContextActions((target) => {
    const row = target.closest("[data-path]");
    const path = row?.getAttribute("data-path");
    const entry = rows.find((candidate) => candidate.kind === "entry" && candidate.path === path);
    return actionsFor(entry?.kind === "entry" ? entry.entry : null);
  });

  useEffect(() => {
    setPlace(session.current);
    const index = rows.findIndex((row) => row.kind === "entry" && row.path === session.current);
    const view = scroller.current;
    if (index >= 0 && view !== null) {
      const above = index * ROW;
      if (above < view.scrollTop) {
        view.scrollTop = above;
      } else if (above + ROW > view.scrollTop + view.clientHeight) {
        view.scrollTop = above + ROW - view.clientHeight;
      }
    }
    // The tree follows what is shown, not every rebuild of its rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.current]);

  const press = (row: Extract<TreeRow, { kind: "entry" }>, event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey) {
      onOpenInTab(row.entry);
      return;
    }
    setPlace(row.path);
    if (row.entry.kind === "folder") {
      session.toggle(row.path, !(row.open && session.current === row.path));
    }
    session.show(row.path);
  };

  const keys = (event: KeyboardEvent) => {
    const move = treeKey(rows, at < 0 ? rows.findIndex((row) => row.kind === "entry") : at, event.key);
    if (move === null) {
      return;
    }
    event.preventDefault();
    const row = rows[move.index]!;
    if (move.toggle !== undefined) {
      session.toggle(move.toggle.path, move.toggle.open);
    }
    if (move.open !== undefined) {
      session.show(move.open);
      if (row.kind === "entry" && row.entry.kind === "folder") {
        session.toggle(row.path, !row.open);
      }
    }
    if (row.kind === "entry") {
      setPlace(row.path);
      const view = scroller.current!;
      const edge = move.index * ROW;
      view.scrollTop = Math.min(Math.max(view.scrollTop, edge + ROW - view.clientHeight), edge);
    }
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
    <div
      {...context}
      ref={scroller}
      role="tree"
      aria-label="Files"
      tabIndex={0}
      onKeyDown={keys}
      onScroll={(event) => setTop(event.currentTarget.scrollTop)}
      className="scroll min-h-0 flex-1 overflow-auto outline-none"
    >
      <div className="relative" style={{ height: rows.length * ROW }}>
        {rows.slice(from, to).map((row, offset) => {
          const index = from + offset;
          const style = { position: "absolute" as const, top: index * ROW, height: ROW, left: 0, right: 0, paddingLeft: 12 + row.depth * 12 };
          if (row.kind === "loading") {
            return <span key={`loading:${row.path}`} style={style} className="flex items-center text-[12px] text-ink-ghost">…</span>;
          }
          if (row.kind === "empty") {
            return <span key={`empty:${row.path}`} style={style} className="flex items-center pl-4 text-[12px] text-ink-ghost">Empty</span>;
          }
          if (row.kind === "error") {
            return (
              <button key={`error:${row.path}`} type="button" style={style} onClick={() => void refetchOf(row.path)} className="flex items-center pl-4 text-left text-[12px] text-error">
                Couldn’t list this · Retry
              </button>
            );
          }
          const folder = row.entry.kind === "folder";
          const shown = session.current === row.path;
          const unsaved = session.docs.get(row.path)?.dirty === true;
          const mark = folder ? git?.folders.get(row.path) : git?.files.get(row.path);
          return (
            <div
              key={row.path}
              role="treeitem"
              aria-level={row.depth + 1}
              aria-expanded={folder ? row.open : undefined}
              aria-selected={shown}
              data-path={row.path}
              style={style}
              onPointerDown={(event) => pressLink(event, { label: row.entry.name, markdown: fileMarkdownLink(row.path, folder) })}
              onClick={(event) => press(row, event)}
              onAuxClick={(event) => event.button === 1 && onOpenInTab(row.entry)}
              className={`ui-trans group flex cursor-default items-center gap-1.5 pr-3 text-[13px] ${shown ? "bg-[var(--hl-on)] text-ink" : "text-ink-muted hover:bg-[var(--hl-hover)] hover:text-ink"} ${place === row.path ? "shadow-[inset_2px_0_0_var(--sage-line)]" : ""}`}
            >
              <span aria-hidden className={`w-3 flex-none text-center text-[10px] text-ink-ghost transition-transform ${folder ? (row.open ? "rotate-90" : "") : "invisible"}`}>
                ›
              </span>
              <span className={`min-w-0 flex-1 truncate ${folder ? "text-ink" : ""}`}>{row.entry.name}</span>
              {mark === undefined ? null : <GitMarkView mark={mark} folder={folder} />}
              {unsaved ? <span aria-label="Unsaved" className="dot size-1.5 flex-none" style={{ background: "var(--due-ink)" }} /> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
