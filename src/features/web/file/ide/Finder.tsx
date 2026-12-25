import { useEffect, useMemo, useRef, type KeyboardEvent, type ReactNode, type UIEvent } from "react";
import { motion } from "motion/react";
import { useFoundFiles } from "../../../../shared/components/Files";
import { pressLink } from "../../../../shared/interaction/linkDrag";
import { nearEnd, useListNav } from "../../../../shared/interaction/useListNav";
import { useSettledEnter } from "../../../../shared/interaction/useSettledEnter";
import { baseName, fileMarkdownLink, parentPath } from "../../../../shared/lib/content/fileLink";
import { failureProps } from "../../../../shared/lib/ux/moduleState";
import { matchName } from "../../../../shared/lib/ux/fuzzy";
import { SPRING_GLIDE } from "../../../../shared/motion";
import { MarkedText } from "../../../../shared/ui/MarkedText";
import { finderQuery } from "./finderQuery";

/** What {@link usePlaceFinder} is asked for. */
export type PlaceFinderOptions = {
  /** The tab's root: every file and folder under it can be found. */
  root: string;
  /** The folder the tab is in; places under it rank first. */
  scope: string;
  /** Places shown before, newest first, listed first while nothing is typed. */
  recent: readonly string[];
  /** What is typed in the address; "" lists the recents, then the newest, and null (the finder is closed) asks nothing. */
  query: string | null;
  /** A place was chosen; `background` is Cmd or Ctrl held, which opens it in a tab behind and keeps the finder. */
  onChoose: (path: string, folder: boolean, background: boolean) => void;
};

/** What {@link usePlaceFinder} gives back: the keys for the address field, and the list that hangs under it. */
export type PlaceFinder = { onKeyDown: (event: KeyboardEvent) => void; list: ReactNode };

/**
 * The file tab's one finder, driven from its address: the files and folders under the root as the box finds them ({@link useFoundFiles}), those under the current folder first, asked as the address is
 * typed over. While nothing is typed the recents come first, then the newest. Arrows move, Enter opens, Cmd or Ctrl with Enter opens behind; the list keeps the field's focus when pressed.
 */
export function usePlaceFinder({ root, scope, recent, query, onChoose }: PlaceFinderOptions): PlaceFinder {
  const typed = finderQuery(root, query ?? "");
  const found = useFoundFiles(query === null ? null : { query: typed, cwd: root, ...(scope === root ? {} : { near: scope }) });
  const rows = useMemo(() => {
    const folders = new Set(found.entries.filter((entry) => entry.is_dir).map((entry) => entry.path));
    const visited = typed === "" ? recent.filter((path) => path.startsWith(`${root}/`)) : [];
    return [...new Set([...visited, ...found.entries.map((entry) => entry.path)])].map((path) => ({ path, folder: folders.has(path) }));
  }, [found.entries, recent, typed, root]);
  const choose = (index: number, background: boolean) => rows[index] !== undefined && onChoose(rows[index].path, rows[index].folder, background);
  const nav = useListNav(rows.length, query ?? "", choose);
  const waits = useSettledEnter(found.settled, query ?? "", (background) => void choose(0, background));
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [nav.active, query]);
  const problem = found.status === "offline" ? { title: "dadi is unreachable", detail: "Files open when this computer is back on the network." } : found.status === "failed" ? { title: "The box didn’t list its files", detail: failureProps(found.error).detail } : null;
  const onScroll = (event: UIEvent<HTMLDivElement>) => nearEnd(event.currentTarget) && found.loadMore();
  const list = (
    <div ref={box} onScroll={onScroll} id="place-finder" role="listbox" aria-label="Files and folders" onMouseDown={(event) => event.preventDefault()} className="scroll max-h-[min(440px,60vh)] overflow-auto py-1.5" data-selectable>
      {problem !== null ? (
        <p role="status" className="px-4 py-6 text-center text-[13px] text-ink-muted">
          <span className="block text-[14px] font-semibold text-ink">{problem.title}</span>
          {problem.detail}
        </p>
      ) : rows.length === 0 && found.looking ? (
        <div aria-busy className="flex flex-col gap-3 px-4 py-3">
          {[70, 52, 84].map((width) => (
            <span key={width} className="h-2.5 animate-pulse rounded-full bg-rule/60" style={{ width: `${width}%` }} />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p role="status" className="mx-1.5 rounded-[10px] px-3.5 py-2 text-[13.5px] text-ink-faint">
          No match
        </p>
      ) : (
        rows.map(({ path, folder }, index) => {
          const name = baseName(path);
          const where = parentPath(path) === root ? "" : parentPath(path).slice(root.length + 1);
          const selected = index === nav.active;
          return (
            <div
              key={path}
              id={`place-finder-${index}`}
              role="option"
              aria-selected={selected}
              onPointerMove={() => nav.setActive(index)}
              onPointerDown={(event) => pressLink(event, { label: name, markdown: fileMarkdownLink(path, folder) })}
              onClick={(event) => choose(index, event.metaKey || event.ctrlKey)}
              className="relative mx-1.5 flex cursor-default items-baseline gap-3 rounded-[10px] px-3.5 py-1.5 text-[13.5px] text-ink-muted"
            >
              {selected ? <motion.span layoutId="place-finder-active" transition={SPRING_GLIDE} className="absolute inset-0 rounded-[10px] bg-[var(--hl-on)]" /> : null}
              <span className="relative min-w-0 truncate text-ink">
                <MarkedText text={name} at={matchName(typed, name, where)?.at ?? []} />
                {folder ? "/" : ""}
              </span>
              <span dir="rtl" className="relative min-w-0 flex-1 truncate text-right text-[12px] text-ink-faint">
                <bdi>{where}</bdi>
              </span>
            </div>
          );
        })
      )}
    </div>
  );
  return { onKeyDown: (event) => void (waits(event, nav.active) || nav.onKeyDown(event)), list };
}
