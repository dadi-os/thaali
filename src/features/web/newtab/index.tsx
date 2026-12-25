import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { getOpenTab, setOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { useBoxEntries } from "../../../shared/components/Files";
import { focusApp } from "../../../shared/desktop/browser";
import { useListNav } from "../../../shared/interaction/useListNav";
import { failureProps } from "../../../shared/lib/ux/moduleState";
import { FADE, SPRING_GLIDE, stagger } from "../../../shared/motion";
import { MarkedText } from "../../../shared/ui/MarkedText";
import { useSearchEngine } from "../address";
import { failureWords, useWebActions } from "../data/useWebActions";
import { useOpenFile } from "../file/useOpenFile";
import { useNewTerminal } from "../terminal/useNewTerminal";
import { restingRows, searchRows, type Row } from "./rows";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

/** Props of {@link NewTab}. */
export type NewTabProps = {
  tree: NasWebTree;
  /** The blank tab the page is shown in; whatever is chosen opens in its place. */
  tab: NasWebTab;
  /** An address or search was chosen: the blank tab itself loads it. */
  onAddress: (url: string) => void;
};

/**
 * The page a new tab lands on, drawn by the app in the page's slot: one focused field that takes an address or a search and also finds the workspace's tabs and the box's files and folders,
 * all in one list marked by what each opens (web, file, folder, terminal). Enter opens the highlighted row in place of the blank tab (a page loads in it; a file, folder, terminal or other tab
 * replaces it), Cmd/Ctrl-Enter opens it as another tab and keeps the blank one, the arrows and Tab move, and Escape clears the field, then leaves it. Before anything is typed it offers the
 * workspace's pinned and recent tabs and a new terminal.
 */
export function NewTab({ tree, tab, onAddress }: NewTabProps) {
  const engine = useSearchEngine();
  const box = useBoxEntries();
  const web = useWebActions();
  const openFile = useOpenFile();
  const newTerminal = useNewTerminal();
  const [query, setQuery] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = query.trim() !== "";
  const rows = useMemo(() => (typed ? searchRows(query, tree, tab, box.entries, engine) : restingRows(tree, tab)), [typed, query, tree, tab, box.entries, engine]);

  useEffect(() => {
    let current = true;
    void focusApp()
      .catch(() => undefined)
      .then(() => requestAnimationFrame(() => current && field.current?.focus()));
    return () => {
      current = false;
    };
  }, [tab.id]);

  const choose = async (index: number, beside: boolean) => {
    const { target } = rows[index] ?? {};
    if (target === undefined) {
      return;
    }
    try {
      if (target.kind === "address") {
        if (!beside) {
          onAddress(target.url);
          return;
        }
        setOpenTab((await web.createTab(tab.workspace_id, target.url, tab.id)).id);
        return;
      }
      if (target.kind === "tab") {
        setOpenTab(target.id);
      } else if (target.kind === "path") {
        await openFile(target.path, target.folder);
      } else {
        await newTerminal();
      }
      if (!beside && getOpenTab() !== tab.id) {
        await web.deleteTab(tab);
      }
    } catch (error) {
      pushToast({ key: "newtab-open", tone: "error", title: "Couldn’t open that", body: failureWords(error) });
    }
  };

  const nav = useListNav(rows.length, query, (index, modified) => void choose(index, modified));
  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [nav.active, rows]);
  const move = (delta: number) => nav.setActive((nav.active + delta + rows.length) % Math.max(1, rows.length));

  const status =
    box.status === "offline" ? { text: "Files appear when dadi is reachable.", tone: "muted" }
    : box.status === "failed" ? { text: `The box didn’t list its files. ${failureProps(box.error).detail}`, tone: "error" }
    : typed && box.status === "loading" ? { text: "Looking through files…", tone: "muted" }
    : typed && rows.every((row) => row.target.kind === "address") ? { text: "No tab or file matches.", tone: "muted" }
    : null;

  return (
    <div className="absolute inset-0 overflow-auto" data-new-tab="">
      <div className="mx-auto flex w-full max-w-[600px] flex-col gap-3 px-6 pt-[14vh] pb-10">
        <h1 className="sr-only">New tab</h1>
        <input
          ref={field}
          role="combobox"
          aria-expanded
          aria-controls="new-tab-list"
          aria-activedescendant={rows.length === 0 ? undefined : `new-tab-${nav.active}`}
          aria-label="Search, enter an address, or open a file"
          autoComplete="off"
          spellCheck={false}
          data-selectable
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Tab" && rows.length > 0) {
              event.preventDefault();
              move(event.shiftKey ? -1 : 1);
            } else if (event.key === "Escape") {
              if (query === "") {
                field.current?.blur();
              } else {
                setQuery("");
              }
            } else {
              nav.onKeyDown(event);
            }
          }}
          placeholder="Search, enter an address, or open a file"
          className="h-12 w-full rounded-[14px] bg-sage-fill px-4 text-[16px] text-ink outline-none transition-shadow duration-slow ease-dadi placeholder:text-ink-faint focus-visible:shadow-[0_0_0_1.5px_var(--ink-faint)]"
        />
        <div ref={list} id="new-tab-list" role="listbox" aria-label="Suggestions" className="flex flex-col">
          {rows.map((row, index) => (
            <Item key={row.key} row={row} index={index} previous={rows[index - 1]} active={nav.active === index} onHover={() => nav.setActive(index)} onChoose={(beside) => void choose(index, beside)} />
          ))}
        </div>
        {status === null ? null : (
          <p role="status" className={`px-3 text-[12.5px] ${status.tone === "error" ? "text-error" : "text-ink-faint"}`}>
            {status.text}
          </p>
        )}
        {typed && rows.length > 0 ? (
          <p className="flex gap-4 px-3 pt-1 text-[11.5px] text-ink-faint">
            <span>↵ open</span>
            <span>⌘↵ open beside</span>
            <span>esc clear</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Item({ row, index, previous, active, onHover, onChoose }: { row: Row; index: number; previous: Row | undefined; active: boolean; onHover: () => void; onChoose: (beside: boolean) => void }) {
  const heading = row.group !== undefined && row.group !== previous?.group;
  return (
    <motion.div {...FADE} transition={{ ...FADE.transition, delay: stagger(index, 0.015, 0.15) }} layout="position">
      {heading ? <p className="px-3 pt-4 pb-1 text-[11.5px] font-semibold tracking-wide text-ink-faint uppercase">{row.group}</p> : null}
      <div
        id={`new-tab-${index}`}
        role="option"
        aria-selected={active}
        onPointerMove={onHover}
        onClick={(event) => onChoose(event.metaKey || event.ctrlKey)}
        className="relative flex h-10 cursor-default items-center gap-3 rounded-[10px] px-3 text-[14px] text-ink"
      >
        {active ? <motion.span layoutId="new-tab-active" transition={SPRING_GLIDE} className="absolute inset-0 rounded-[10px] bg-[var(--hl-on)]" /> : null}
        <span className="relative max-w-[60%] flex-none truncate">
          <MarkedText text={row.label} at={row.at} />
        </span>
        <span dir="rtl" className="relative min-w-0 flex-1 truncate text-left text-[12.5px] text-ink-faint">
          <bdi>{row.detail}</bdi>
        </span>
        <span className="relative flex-none text-[11.5px] text-ink-faint">{row.mark}</span>
      </div>
    </motion.div>
  );
}
