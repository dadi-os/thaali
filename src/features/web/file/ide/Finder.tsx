import { useEffect, useMemo, useRef, type KeyboardEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { isMeshOnline } from "../../../../shared/api";
import { BOX_SEARCH_LIMIT, useBoxEntries } from "../../../../shared/components/Files/useBoxEntries";
import { useConnection } from "../../../../shared/hooks/useConnection";
import { pressLink } from "../../../../shared/interaction/linkDrag";
import { useListNav } from "../../../../shared/interaction/useListNav";
import { baseName, fileMarkdownLink, parentPath } from "../../../../shared/lib/content/fileLink";
import { failureProps } from "../../../../shared/lib/ux/moduleState";
import { FADE, SPRING_GLIDE, stagger } from "../../../../shared/motion";
import { rankPlaces } from "./ranking";

/** How many matches are drawn. */
const SHOWN = 40;

/** The characters of `text` with the matched ones in ink, the rest as they were. */
function Marked({ text, at, offset = 0 }: { text: string; at: number[]; offset?: number }) {
  const hit = new Set(at.map((index) => index - offset));
  return (
    <>
      {[...text].map((char, index) => (
        <span key={index} className={hit.has(index) ? "font-semibold text-ink" : undefined}>
          {char}
        </span>
      ))}
    </>
  );
}

/** What {@link usePlaceFinder} is asked for. */
export type PlaceFinderOptions = {
  /** The tab's root: every file and folder under it can be found. */
  root: string;
  /** The folder the tab is in; places under it rank first. */
  scope: string;
  /** Places shown before, newest first, listed first while nothing is typed. */
  recent: readonly string[];
  /** What is typed in the address; "" lists the recents, then the newest. */
  query: string;
  /** A place was chosen; `background` is Cmd or Ctrl held, which opens it in a tab behind and keeps the finder. */
  onChoose: (path: string, folder: boolean, background: boolean) => void;
};

/** What {@link usePlaceFinder} gives back: the keys for the address field, and the list that hangs under it. */
export type PlaceFinder = { onKeyDown: (event: KeyboardEvent) => void; list: ReactNode };

/**
 * The file tab's one finder, driven from its address: the files and folders under the root, matched as the address is
 * typed over ({@link rankPlaces}: places under the current folder first, then the score), recents first while nothing is
 * typed (then the newest under the current folder, then the newest anywhere). Arrows move, Enter opens, Cmd or Ctrl with Enter opens behind; the list keeps the field's focus when pressed.
 */
export function usePlaceFinder({ root, scope, recent, query, onChoose }: PlaceFinderOptions): PlaceFinder {
  const { state: connection } = useConnection();
  const found = useBoxEntries();
  const entries = useMemo(() => found.entries.filter((entry) => entry.path.startsWith(`${root}/`)), [found.entries, root]);
  const folders = useMemo(() => new Set(entries.filter((entry) => entry.is_dir).map((entry) => entry.path)), [entries]);
  const typed = query.trim() !== "";
  const rows = useMemo(() => {
    const names = entries.map((entry) => entry.path);
    const below = names.filter((path) => scope !== root && path.startsWith(`${scope}/`));
    const paths = typed ? names : [...new Set([...recent.filter((path) => path.startsWith(`${root}/`)), ...below, ...names])];
    return rankPlaces(paths, query, root, scope).slice(0, SHOWN);
  }, [entries, recent, query, root, scope, typed]);
  const choose = (index: number, background: boolean) => onChoose(rows[index]!.path, folders.has(rows[index]!.path), background);
  const nav = useListNav(rows.length, query, choose);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [nav.active, rows]);
  const problem = !isMeshOnline(connection) ? { title: "dadi is unreachable", detail: "Files open when this computer is back on the network." } : found.status === "failed" ? { title: "The box didn’t list its files", detail: failureProps(found.error).detail } : null;
  const list = (
    <div ref={box} id="place-finder" role="listbox" aria-label="Files and folders" onMouseDown={(event) => event.preventDefault()} className="scroll max-h-[min(440px,60vh)] overflow-auto py-1.5" data-selectable>
      {problem !== null ? (
        <p role="status" className="px-4 py-6 text-center text-[13px] text-ink-muted">
          <span className="block text-[14px] font-semibold text-ink">{problem.title}</span>
          {problem.detail}
        </p>
      ) : found.status === "loading" ? (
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
        <>
          <AnimatePresence initial={false}>
            {rows.map(({ path, at }, index) => {
              const relative = path.slice(root.length + 1);
              const name = baseName(path);
              const where = parentPath(path) === root ? "" : relative.slice(0, relative.length - name.length - 1);
              const selected = index === nav.active;
              return (
                <motion.div
                  key={path}
                  id={`place-finder-${index}`}
                  role="option"
                  aria-selected={selected}
                  {...FADE}
                  transition={{ ...FADE.transition, delay: stagger(index, 0.012, 0.12) }}
                  onPointerMove={() => nav.setActive(index)}
                  onPointerDown={(event) => pressLink(event, { label: name, markdown: fileMarkdownLink(path, folders.has(path)) })}
                  onClick={(event) => choose(index, event.metaKey || event.ctrlKey)}
                  className="relative mx-1.5 flex cursor-default items-baseline gap-3 rounded-[10px] px-3.5 py-1.5 text-[13.5px] text-ink-muted"
                >
                  {selected ? <motion.span layoutId="place-finder-active" transition={SPRING_GLIDE} className="absolute inset-0 rounded-[10px] bg-[var(--hl-on)]" /> : null}
                  <span className="relative flex-none text-ink">
                    {at.length === 0 ? name : <Marked text={name} at={at.filter((one) => one >= relative.length - name.length)} offset={relative.length - name.length} />}
                    {folders.has(path) ? "/" : ""}
                  </span>
                  <span dir="rtl" className="relative min-w-0 flex-1 truncate text-right text-[12px] text-ink-faint">
                    <bdi>{where}</bdi>
                  </span>
                </motion.div>
              );
            })}
          </AnimatePresence>
          {found.truncated ? <p className="px-4 pt-2 pb-1 text-[11.5px] text-ink-faint">Searching the {BOX_SEARCH_LIMIT.toLocaleString()} newest files</p> : null}
        </>
      )}
    </div>
  );
  return { onKeyDown: nav.onKeyDown, list };
}
