import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { isMeshOnline, nas } from "../../../shared/api";
import { useConnection } from "../../../shared/hooks/useConnection";
import { useMenuAction } from "../../../shared/desktop/menu";
import { useListNav } from "../../../shared/interaction/useListNav";
import { BOX_HOME, baseName, parentPath } from "../../../shared/lib/content/fileLink";
import { fuzzyMatch, rank } from "../../../shared/lib/ux/fuzzy";
import { Modal } from "../../../shared/overlay/Modal";
import { FADE, SPRING_GLIDE, stagger } from "../../../shared/motion";
import { failureProps } from "../../../shared/lib/ux/moduleState";
import { useNewTerminal } from "../terminal/useNewTerminal";
import { useOpenFile } from "./useOpenFile";

/** How many of the newest paths the palette searches; Nas answers newest first. */
const SEARCH_LIMIT = 5000;
/** How many matches are drawn. */
const SHOWN = 40;

/** Paths nobody opens on purpose: dot folders (the trash, caches) and dependencies. */
function isNoise(path: string, root: string): boolean {
  return path.slice(root.length + 1).split("/").some((segment) => segment.startsWith(".") || segment === "node_modules");
}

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

/**
 * Quick open, Cmd/Ctrl-O: a field and the newest files of the box under it, in type alone. Typing narrows by subsequence (`sch` finds `schedule.ts`) with the best match first;
 * the arrows move, Enter opens the path as a tab, Cmd/Ctrl-Enter makes the tab and keeps the palette's place, Escape leaves.
 * The palette is also the seed of the `@` link menu: the field, the keyboard list (`useListNav`) and the matching (`fuzzy`) are the shared parts.
 */
export function QuickOpen() {
  const [open, setOpen] = useState(false);
  const openBox = useOpenFile();
  useMenuAction("file.quickOpen", () => setOpen(true));
  return (
    <Modal open={open} onClose={() => setOpen(false)} label="Open a file" panelClassName="" panelStyle={{ width: 620, maxWidth: "calc(100% - 64px)", padding: 0, overflow: "hidden" }}>
      <PathPalette root={BOX_HOME} terminal onChoose={(path, folder, background) => void openBox(path, folder, { background })} onClose={() => setOpen(false)} />
    </Modal>
  );
}

/** Props of {@link PathPalette}. */
export type PathPaletteProps = {
  /** The folder searched: the files and folders under it, named from it. */
  root: string;
  /** Places shown before, newest first, listed above the rest while nothing is typed. */
  recent?: readonly string[];
  /** Offers New terminal among the matches. */
  terminal?: boolean;
  /** A path was chosen; `background` is Cmd or Ctrl held, which keeps the palette's place. */
  onChoose: (path: string, folder: boolean, background: boolean) => void;
  onClose: () => void;
};

/** The palette's field and list, for the app's quick open (the whole home, opening tabs) and for an IDE tab's Go to File (its root, opening in place). */
export function PathPalette({ root, recent = [], terminal = false, onChoose, onClose }: PathPaletteProps) {
  const { state: connection } = useConnection();
  const newTerminal = useNewTerminal();
  const [query, setQuery] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const found = useQuery({ queryKey: ["nas", "glob", "palette", root], queryFn: ({ signal }) => nas.globFiles("**/*", root, SEARCH_LIMIT, signal), enabled: isMeshOnline(connection), staleTime: 30_000, retry: false });
  const entries = useMemo(() => (found.data?.entries ?? []).filter((entry) => !isNoise(entry.path, root)), [found.data, root]);
  const folders = useMemo(() => new Set(entries.filter((entry) => entry.is_dir).map((entry) => entry.path)), [entries]);
  const paths = useMemo(() => {
    const names = entries.map((entry) => entry.path);
    return query.trim() === "" ? [...new Set([...recent.filter((path) => path.startsWith(`${root}/`)), ...names])] : names;
  }, [entries, recent, query, root]);
  const rows = useMemo(() => rank(paths, query, (path) => path.slice(root.length + 1)).slice(0, SHOWN), [paths, query, root]);
  const lead = terminal && query.trim() !== "" && fuzzyMatch(query.trim(), "New terminal") !== null ? 1 : 0;
  const choose = (index: number, background: boolean) => {
    if (index < lead) {
      void newTerminal();
      onClose();
      return;
    }
    onChoose(rows[index - lead]!.item, folders.has(rows[index - lead]!.item), background);
    if (!background) {
      onClose();
    }
  };
  const nav = useListNav(rows.length + lead, query, choose);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }), [nav.active, rows]);
  const problem = !isMeshOnline(connection) ? { title: "dadi is unreachable", detail: "Files open when this computer is back on the network." } : found.isError ? { title: "The box didn’t list its files", detail: failureProps(found.error).detail } : null;
  return (
    <div className="flex max-h-[min(520px,70vh)] min-h-0 flex-col" data-selectable>
      <input
        ref={field}
        role="combobox"
        aria-expanded
        aria-controls="quick-open-list"
        aria-activedescendant={rows.length + lead === 0 ? undefined : `quick-open-${nav.active}`}
        aria-label="Open a file"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={nav.onKeyDown}
        placeholder={root === BOX_HOME ? "Open a file or folder" : `Go to a file in ${baseName(root)}`}
        className="h-14 flex-none border-b border-rule bg-transparent px-5 text-[16px] text-ink outline-none placeholder:text-ink-faint"
      />
      <div ref={list} id="quick-open-list" role="listbox" className="scroll min-h-0 flex-1 overflow-auto py-1.5">
        {problem !== null ? (
          <p role="status" className="px-5 py-8 text-center text-[13px] text-ink-muted">
            <span className="block text-[14px] font-semibold text-ink">{problem.title}</span>
            {problem.detail}
          </p>
        ) : found.data === undefined ? (
          <div aria-busy className="flex flex-col gap-3 px-5 py-4">
            {[70, 52, 84, 46].map((width) => (
              <span key={width} className="h-2.5 animate-pulse rounded-full bg-rule/60" style={{ width: `${width}%` }} />
            ))}
          </div>
        ) : rows.length + lead === 0 ? (
          <p role="status" className="px-5 py-8 text-center text-[13px] text-ink-muted">
            Nothing matches “{query}”
          </p>
        ) : (
          <>
            {query.trim() === "" ? <p className="px-5 pt-1 pb-1.5 text-[11.5px] font-semibold tracking-wide text-ink-faint uppercase">{recent.length > 0 ? "Recent, then newest" : "Newest"}</p> : null}
            {lead === 0 ? null : (
              <div id="quick-open-0" role="option" aria-selected={nav.active === 0} onPointerMove={() => nav.setActive(0)} onClick={() => choose(0, false)} className="relative mx-1.5 flex cursor-default items-baseline gap-3 rounded-[10px] px-3.5 py-2 text-[13.5px] text-ink">
                {nav.active === 0 ? <motion.span layoutId="quick-open-active" transition={SPRING_GLIDE} className="absolute inset-0 rounded-[10px] bg-[var(--hl-on)]" /> : null}
                <span className="relative">New terminal</span>
                <span className="relative min-w-0 flex-1 truncate text-right text-[12px] text-ink-faint">in the box home</span>
              </div>
            )}
            <AnimatePresence initial={false}>
              {rows.map(({ item: path }, rowIndex) => {
                const index = rowIndex + lead;
                const relative = path.slice(root.length + 1);
                const name = baseName(path);
                const where = parentPath(path) === root ? "" : relative.slice(0, relative.length - baseName(path).length - 1);
                const match = query.trim() === "" ? null : fuzzyMatch(query.trim(), relative);
                const selected = index === nav.active;
                return (
                  <motion.div
                    key={path}
                    id={`quick-open-${index}`}
                    role="option"
                    aria-selected={selected}
                    {...FADE}
                    transition={{ ...FADE.transition, delay: stagger(index, 0.012, 0.12) }}
                    onPointerMove={() => nav.setActive(index)}
                    onClick={(event) => choose(index, event.metaKey || event.ctrlKey)}
                    className="relative mx-1.5 flex cursor-default items-baseline gap-3 rounded-[10px] px-3.5 py-2 text-[13.5px] text-ink-muted"
                  >
                    {selected ? <motion.span layoutId="quick-open-active" transition={SPRING_GLIDE} className="absolute inset-0 rounded-[10px] bg-[var(--hl-on)]" /> : null}
                    <span className="relative flex-none text-ink">
                      {match === null ? name : <Marked text={name} at={match.at.filter((at) => at >= relative.length - name.length)} offset={relative.length - name.length} />}{folders.has(path) ? "/" : ""}
                    </span>
                    <span dir="rtl" className="relative min-w-0 flex-1 truncate text-right text-[12px] text-ink-faint">
                      <bdi>{where}</bdi>
                    </span>
                  </motion.div>
                );
              })}
            </AnimatePresence>
            {found.data.truncated ? <p className="px-5 pt-2 pb-1 text-[11.5px] text-ink-faint">Searching the {SEARCH_LIMIT.toLocaleString()} newest files</p> : null}
          </>
        )}
      </div>
      <p className="flex flex-none gap-4 border-t border-rule px-5 py-2 text-[11.5px] text-ink-faint">
        <span>↵ open</span>
        <span>⌘↵ open and stay</span>
        <span>esc close</span>
      </p>
    </div>
  );
}
