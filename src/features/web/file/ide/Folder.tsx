import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { isMeshOnline, nas } from "../../../../shared/api";
import { useConnection } from "../../../../shared/hooks/useConnection";
import { useModuleState } from "../../../../shared/hooks/useModuleState";
import { useSize } from "../../../../shared/hooks/useSize";
import { useContextActions } from "../../../../shared/interaction/contextMenu";
import { pressLink } from "../../../../shared/interaction/linkDrag";
import { failureProps } from "../../../../shared/lib/ux/moduleState";
import { fileMarkdownLink, parentPath } from "../../../../shared/lib/content/fileLink";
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

const ROW = 32;
const COLUMNS = "grid grid-cols-[minmax(0,1fr)_96px_80px] items-center gap-3 px-5";

/**
 * A folder as the stage shows it: its entries in a list by name, modified or size, the rows in view only (a folder of thousands costs what one of ten does), a filter that narrows as you type.
 * Enter or a double press opens a row (a folder shows in place, a file takes the stage), Backspace goes up a level, the right button offers the file actions.
 */
export function Folder({ path, entry }: { path: string; entry: NasFileEntry | null }) {
  const { session, actionsFor, hidden, git } = useIde();
  const { state: connection } = useConnection();
  const query = useQuery({ queryKey: [...listKey(path), hidden], queryFn: ({ signal }) => nas.listFiles(path, hidden, signal), enabled: isMeshOnline(connection) });
  const state = useModuleState(query, (list) => list.entries.length === 0);
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [filter, setFilter] = useState("");
  const [place, setPlace] = useState(0);
  const [scroller, size] = useSize<HTMLDivElement>();
  const [top, setTop] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const context = useContextActions((target) => {
    const row = target.closest("[data-path]")?.getAttribute("data-path");
    const found = query.data?.entries.find((one) => one.path === row);
    return actionsFor(found ?? entry);
  });
  const rows = useMemo(() => arrange(withGhosts(query.data?.entries ?? [], git?.ghosts.get(path)), sort, filter), [query.data, sort, filter, git, path]);
  const { from, to } = windowOf(top, size.height, ROW, rows.length);
  const open = (row: NasFileEntry) => session.show(row.path);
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
      session.show(parentPath(path));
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
            <div className={`${COLUMNS} h-8 flex-none border-b border-rule text-[11.5px] text-ink-faint`}>
              {(["name", "modified", "size"] as const).map((key) => (
                <button key={key} type="button" onClick={() => setSort(nextSort(sort, key))} className={`ui-trans flex items-center gap-1 hover:text-ink-muted ${key === "size" ? "justify-end" : ""} ${sort.key === key ? "text-ink-muted" : ""}`}>
                  {key === "name" ? "Name" : key === "modified" ? "Modified" : "Size"}
                  {sort.key === key ? <span aria-hidden>{sort.descending ? "↓" : "↑"}</span> : null}
                </button>
              ))}
            </div>
            <div ref={scroller} onScroll={(event) => setTop(event.currentTarget.scrollTop)} className="scroll min-h-0 flex-1 overflow-auto">
              {rows.length === 0 ? (
                <p role="status" className="px-5 py-8 text-center text-[13px] text-ink-muted">
                  Nothing here is named “{filter}”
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
                        onPointerDown={(event) => pressLink(event, { label: row.name, markdown: fileMarkdownLink(row.path, folder) })}
                        onClick={() => setPlace(index)}
                        onDoubleClick={() => open(row)}
                        className={`${COLUMNS} ui-trans cursor-default text-[13.5px] ${index === place ? "bg-[var(--hl-on)]" : "hover:bg-[var(--hl-hover)]"}`}
                      >
                        <span className={`min-w-0 truncate ${folder ? "font-medium text-ink" : "text-ink"}`}>
                          {row.name}
                          {folder ? <span className="text-ink-ghost">/</span> : null}
                          {git?.files.get(row.path) === "deleted" ? <span className="ml-2 text-[12px] text-ink-ghost">deleted</span> : null}
                          {(() => {
                            const mark = folder ? git?.folders.get(row.path) : git?.files.get(row.path);
                            return mark === undefined ? null : <span className="ml-2 inline-flex align-middle"><GitMarkView mark={mark} folder={folder} /></span>;
                          })()}
                        </span>
                        <span className="font-numeric text-[12px] text-ink-faint">{modifiedLabel(row)}</span>
                        <span className="text-right font-numeric text-[12px] text-ink-faint">{sizeLabel(row)}</span>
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
    <div {...context} ref={list} tabIndex={0} onKeyDown={keys} className="flex min-h-0 flex-1 flex-col outline-none">
      <Header
        path={path}
        entry={entry}
        status={state.kind === "ready" ? `${query.data!.entries.length.toLocaleString()} items` : undefined}
        controls={
          state.kind === "ready" ? (
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              onKeyDown={(event) => event.stopPropagation()}
              placeholder="Filter"
              aria-label="Filter this folder"
              spellCheck={false}
              className="sfi h-6 w-36 rounded-[8px] border border-rule bg-transparent px-2 text-[12.5px] text-ink outline-none placeholder:text-ink-faint focus:border-sage-line"
            />
          ) : undefined
        }
      />
      {body}
    </div>
  );
}
