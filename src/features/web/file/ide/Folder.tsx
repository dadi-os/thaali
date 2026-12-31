import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { isMeshOnline, nas } from "../../../../shared/api";
import { useConnection } from "../../../../shared/hooks/useConnection";
import { useModuleState } from "../../../../shared/hooks/useModuleState";
import { useSize } from "../../../../shared/hooks/useSize";
import { useContextActions } from "../../../../shared/interaction/contextMenu";
import { dragProps } from "../../../../shared/interaction/drag";
import { failureProps } from "../../../../shared/lib/ux/moduleState";
import { parentPath } from "../../../../shared/lib/content/fileLink";
import { carriedFile, folderDropKey } from "../fileDrag";
import { UploadRow } from "./UploadRow";
import { Button } from "../../../../shared/ui/Button";
import type { NasFileEntry } from "../../../../types/nas";
import { listKey } from "../explorer/useFolder";
import { arrange, DEFAULT_SORT, modifiedLabel, nextSort, sizeLabel, type Sort } from "../explorer/listing";
import { Loading, Notice } from "../Notice";
import { useIde } from "./context";
import { GitMarkView } from "../git/GitMarkView";
import { withGhosts } from "../git/status";
import { Header } from "./Header";
import { windowOf } from "./model";

const ROW = 38;
/** Name, modified and size; in a folder under 420 px wide, the name alone. */
const COLUMNS = "grid grid-cols-[minmax(0,1fr)_96px_80px] items-center gap-3 px-5 @max-[420px]:grid-cols-1";
const WIDE = "@max-[420px]:hidden";

/**
 * A folder as the stage shows it: its entries in a list by name, modified or size, the rows in view only (a folder of thousands costs what one of ten does) (finding is the address's, above it).
 * Enter or a double press opens a row (a folder shows in place, a file takes the stage) and Backspace goes up a level, which only look around: the tab and its tree stay where they are; the right button offers the file actions.
 */
export function Folder({ path, entry }: { path: string; entry: NasFileEntry | null }) {
  const { session, actionsFor, hidden, git, uploads } = useIde();
  useSyncExternalStore(session.subscribe, session.snapshot);
  const { state: connection } = useConnection();
  const query = useQuery({ queryKey: [...listKey(path), hidden], queryFn: ({ signal }) => nas.listFiles(path, hidden, signal), enabled: isMeshOnline(connection) });
  const state = useModuleState(query, (list) => list.entries.length === 0);
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [place, setPlace] = useState(0);
  const [scroller, size] = useSize<HTMLDivElement>();
  const [top, setTop] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const context = useContextActions((target) => {
    const row = target.closest("[data-path]")?.getAttribute("data-path");
    const found = query.data?.entries.find((one) => one.path === row);
    return actionsFor(found ?? entry);
  });
  const rows = useMemo(() => arrange(withGhosts(query.data?.entries ?? [], git?.ghosts.get(path)), sort, ""), [query.data, sort, git, path]);
  useEffect(() => {
    setPlace(0);
    setTop(0);
    scroller.current?.scrollTo({ top: 0 });
    // Another folder starts at its first row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  const { from, to } = windowOf(top, size.height, ROW, rows.length);
  const open = (row: NasFileEntry) => session.look(row.path);
  const keys = (event: KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step !== 0) {
      event.preventDefault();
      const next = Math.min(rows.length - 1, Math.max(0, place + step));
      setPlace(next);
      const view = scroller.current!;
      view.scrollTop = Math.min(Math.max(view.scrollTop, next * ROW + ROW - view.clientHeight), next * ROW);
    } else if (event.key === "Enter" && rows[place] !== undefined) {
      event.preventDefault();
      open(rows[place]!);
    } else if (event.key === "Backspace" && path !== session.root) {
      event.preventDefault();
      session.look(parentPath(path));
    }
  };

  const body = (() => {
    switch (state.kind) {
      case "loading":
        return <Loading label="Listing the folder" />;
      case "offline":
        return <Notice title="dadi is unreachable" detail="This lists when the computer is back on the network." subject={path} />;
      case "module-offline":
      case "error":
        return (
          <Notice tone="error" title={state.kind === "error" ? "This folder didn’t list" : "Files aren’t available"} detail={failureProps(state.error).detail} subject={path}>
            <Button tone="sage" size="md" pill onClick={() => void query.refetch()}>
              Retry
            </Button>
          </Notice>
        );
      case "empty":
        return (
          <Notice title="This folder is empty" subject={path}>
            <Button tone="quiet" size="md" onClick={() => {
                const action = actionsFor(entry).find((one) => one !== "separator" && one.id === "ide.new-file");
                if (action !== undefined && action !== "separator") {
                  void action.run();
                }
              }}>
              New file
            </Button>
          </Notice>
        );
      case "ready":
        return (
          <>
            <div className={`${COLUMNS} h-9 flex-none border-b border-rule text-[11.5px] text-ink-faint`}>
              {(["name", "modified", "size"] as const).map((key) => (
                <button key={key} type="button" onClick={() => setSort(nextSort(sort, key))} className={`ui-trans flex items-center gap-1 hover:text-ink-muted ${key === "size" ? "justify-end" : ""} ${key === "name" ? "" : WIDE} ${sort.key === key ? "text-ink-muted" : ""}`}>
                  {key === "name" ? "Name" : key === "modified" ? "Modified" : "Size"}
                  {sort.key === key ? <span aria-hidden>{sort.descending ? "↓" : "↑"}</span> : null}
                </button>
              ))}
            </div>
            {session.uploads.filter((one) => one.folder === path || parentPath(one.folder) === path).map((one) => (
              <div key={one.id} className={`flex-none border-b border-rule px-5`} style={{ height: ROW }}>
                <UploadRow upload={one} within={one.folder === path ? undefined : one.folder.slice(path.length + 1)} onRetry={() => uploads.retry(one.id)} onDismiss={() => uploads.dismiss(one.id)} />
              </div>
            ))}
            <div ref={scroller} data-drop={folderDropKey(path)} onScroll={(event) => setTop(event.currentTarget.scrollTop)} className="scroll min-h-0 flex-1 overflow-auto">
              {rows.length === 0 ? (
                <p role="status" className="px-5 py-8 text-center text-[13px] text-ink-muted">
                  This folder is empty
                </p>
              ) : (
                <div className="relative" style={{ height: rows.length * ROW }} role="listbox" aria-label="Contents">
                  {rows.slice(from, to).map((row, offset) => {
                    const index = from + offset;
                    const folder = row.kind === "folder";
                    return (
                      <div
                        key={row.path}
                        role="option"
                        aria-selected={index === place}
                        data-path={row.path}
                        style={{ position: "absolute", top: index * ROW, height: ROW, left: 0, right: 0 }}
                        {...dragProps(carriedFile(row.path, folder, row))}
                        data-drop={folder ? folderDropKey(row.path) : undefined}
                        onClick={() => setPlace(index)}
                        onDoubleClick={() => open(row)}
                        className={`${COLUMNS} ui-trans cursor-default text-[13.5px] ${index === place ? "bg-[var(--hl-on)]" : "hover:bg-[var(--hl-hover)]"}`}
                      >
                        <span data-drag-label="" className={`min-w-0 truncate ${folder ? "font-medium text-ink" : "text-ink"}`}>
                          {row.name}
                          {folder ? <span className="text-ink-ghost">/</span> : null}
                          {git?.files.get(row.path) === "deleted" ? <span className="ml-2 text-[12px] text-ink-ghost">deleted</span> : null}
                          {(() => {
                            const mark = folder ? git?.folders.get(row.path) : git?.files.get(row.path);
                            return mark === undefined ? null : <span className="ml-2 inline-flex align-middle"><GitMarkView mark={mark} folder={folder} /></span>;
                          })()}
                        </span>
                        <span className={`font-numeric text-[12px] text-ink-faint ${WIDE}`}>{modifiedLabel(row)}</span>
                        <span className={`text-right font-numeric text-[12px] text-ink-faint ${WIDE}`}>{sizeLabel(row)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        );
    }
  })();

  return (
    <div {...context} ref={list} tabIndex={0} onKeyDown={keys} className="@container flex min-h-0 flex-1 flex-col outline-none">
      <Header
        path={path}
        entry={entry}
        facts={state.kind === "ready" ? `${query.data!.entries.length.toLocaleString()} ${query.data!.entries.length === 1 ? "item" : "items"}` : undefined}
      />
      {body}
    </div>
  );
}
