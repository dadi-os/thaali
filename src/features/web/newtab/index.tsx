import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getOpenTab, setOpenTab } from "../../../contexts/webTab";
import { openAgent } from "../../../contexts/chat";
import { pushToast } from "../../../contexts/toasts";
import { isMeshOnline, nas } from "../../../shared/api";
import { useBoxEntries } from "../../../shared/components/Files";
import { CandidateMark } from "../../../shared/components/LinkMenu/CandidateMark";
import { focusApp } from "../../../shared/desktop/browser";
import { useConnection } from "../../../shared/hooks/useConnection";
import { agentsQueryOptions } from "../../../shared/hooks/useEvents";
import { useListNav } from "../../../shared/interaction/useListNav";
import { failureProps } from "../../../shared/lib/ux/moduleState";
import { MarkedText } from "../../../shared/ui/MarkedText";
import { Icon } from "../../../shared/ui/Icon";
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
  /** Counts requests to type here (Cmd/Ctrl+L): the field takes the focus with its text selected. */
  editRequest?: number;
};

/**
 * The page a new tab lands on, and the one way to make or reach anything: a single field whose first row is always what Enter does, shown in words under the list.
 * Plain text searches the workspace's tabs, the agents and the box's files together (the `@` menu's sources) and offers the web; `/` or `~/` names a place in the box (and offers to create
 * it), `@` finds an agent, `?` searches the web, `:` is a command line (`:term`, `:e path`, `:mkdir path`). Enter makes the blank tab that thing: an address loads in it, a file, folder or
 * terminal replaces it, another tab is switched to (and the blank one goes); Cmd/Ctrl-Enter keeps the blank tab. Arrows and Tab move, Escape clears, then leaves.
 */
export function NewTab({ tree, tab, onAddress, editRequest = 0 }: NewTabProps) {
  const engine = useSearchEngine();
  const box = useBoxEntries();
  const web = useWebActions();
  const openFile = useOpenFile();
  const newTerminal = useNewTerminal();
  const { state: connection } = useConnection();
  const agents = useQuery({ ...agentsQueryOptions, enabled: isMeshOnline(connection) });
  const [query, setQuery] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = query.trim() !== "";
  const rows = useMemo(() => (typed ? searchRows(query, { tree, tab, agents: agents.data ?? [], entries: box.entries, engine }) : restingRows(tree, tab)), [typed, query, tree, tab, agents.data, box.entries, engine]);

  useEffect(() => {
    let current = true;
    void focusApp()
      .catch(() => undefined)
      .then(() => requestAnimationFrame(() => current && field.current?.focus()));
    return () => {
      current = false;
    };
  }, [tab.id]);
  useEffect(() => {
    if (editRequest > 0) {
      field.current?.focus();
      field.current?.select();
    }
  }, [editRequest]);

  const choose = async (index: number, beside: boolean) => {
    const { action } = rows[index] ?? {};
    if (action === undefined) {
      return;
    }
    try {
      if (action.kind === "complete") {
        setQuery(action.text);
        field.current?.focus();
        return;
      }
      if (action.kind === "agent") {
        openAgent(action.id);
        return;
      }
      if (action.kind === "address") {
        if (!beside) {
          onAddress(action.url);
          return;
        }
        setOpenTab((await web.createTab(tab.workspace_id, action.url, tab.id)).id);
        return;
      }
      if (action.kind === "tab") {
        setOpenTab(action.id);
      } else if (action.kind === "path") {
        await openFile(action.path, action.folder);
      } else if (action.kind === "create") {
        if (action.folder) {
          await nas.makeFolder(action.path);
        } else {
          await nas.writeFile(action.path, "");
        }
        await openFile(action.path, action.folder);
      } else {
        await newTerminal();
      }
      if (!beside && getOpenTab() !== tab.id) {
        await web.deleteTab(tab);
      }
    } catch (error) {
      pushToast({ key: "newtab-open", tone: "error", title: "Couldn’t do that", body: failureWords(error) });
    }
  };

  const nav = useListNav(rows.length, query, (index, modified) => void choose(index, modified));
  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [nav.active, rows]);
  const move = (delta: number) => nav.setActive((nav.active + delta + rows.length) % Math.max(1, rows.length));

  const pathy = /^[~/]/.test(query.trim());
  const status =
    pathy && box.status === "offline" ? { text: "Files appear when dadi is reachable.", tone: "muted" }
    : box.status === "failed" ? { text: `The box didn’t list its files. ${failureProps(box.error).detail}`, tone: "error" }
    : typed && box.status === "loading" && !query.trim().startsWith(":") ? { text: "Looking through files…", tone: "muted" }
    : null;
  const next = rows[nav.active];

  return (
    <div className="absolute inset-0 flex flex-col bg-[var(--bone)]" data-new-tab="">
      <div className="mx-auto flex min-h-0 w-full max-w-[640px] flex-1 flex-col gap-2 px-6 pt-12 pb-4">
        <h1 className="sr-only">New tab</h1>
        <label className="flex h-11 flex-none items-center gap-3 rounded-[12px] bg-sage-fill px-3.5 text-ink-muted ui-trans focus-within:bg-[var(--hl-on)]">
          <Icon name="search" size={16} />
          <input
            ref={field}
            role="combobox"
            aria-expanded
            aria-controls="new-tab-list"
            aria-activedescendant={rows.length === 0 ? undefined : `new-tab-${nav.active}`}
            aria-label="Search, go to an address, open or make anything"
            autoComplete="off"
            autoCapitalize="off"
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
            placeholder="Search, or type an address"
            className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-faint"
          />
        </label>
        <div ref={list} id="new-tab-list" role="listbox" aria-label="Results" className="scroll flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
          {rows.map((row, index) => (
            <Item key={row.key} row={row} index={index} previous={rows[index - 1]} active={nav.active === index} onHover={() => nav.setActive(index)} onChoose={(beside) => void choose(index, beside)} />
          ))}
          {status === null && typed && rows.length === 0 ? <p role="status" className="px-3 pt-3 text-[12.5px] text-ink-faint">Nothing matches.</p> : null}
          {status === null ? null : (
            <p role="status" className={`px-3 pt-3 text-[12.5px] ${status.tone === "error" ? "text-error" : "text-ink-faint"}`}>
              {status.text}
            </p>
          )}
        </div>
        <p className="flex h-6 flex-none items-center gap-3 px-3 text-[12px] text-ink-faint" aria-live="polite">
          {next === undefined ? (
            <span>Type to search · <kbd className="font-sans">/</kbd> path · <kbd className="font-sans">@</kbd> agent · <kbd className="font-sans">:</kbd> commands</span>
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate">↵ {next.enter}</span>
              <span className="flex-none">⌘↵ keep this tab</span>
            </>
          )}
        </p>
      </div>
    </div>
  );
}

function Item({ row, index, previous, active, onHover, onChoose }: { row: Row; index: number; previous: Row | undefined; active: boolean; onHover: () => void; onChoose: (beside: boolean) => void }) {
  const heading = row.group !== undefined && row.group !== previous?.group;
  return (
    <div className="flex-none">
      {heading ? <p className="px-3 pt-3 pb-1 text-[11.5px] font-semibold tracking-wide text-ink-faint uppercase">{row.group}</p> : null}
      <div
        id={`new-tab-${index}`}
        role="option"
        aria-selected={active}
        onPointerMove={onHover}
        onClick={(event) => onChoose(event.metaKey || event.ctrlKey)}
        className={`flex h-9 cursor-default items-center gap-3 rounded-[10px] px-3 text-[14px] text-ink ${active ? "bg-[var(--hl-on)]" : ""}`}
      >
        <span className="flex size-4 flex-none items-center justify-center text-ink-muted">
          <CandidateMark mark={row.mark} />
        </span>
        <span className="max-w-[60%] flex-none truncate">
          <MarkedText text={row.label} at={row.at} />
        </span>
        <span dir="rtl" className="min-w-0 flex-1 truncate text-left text-[12.5px] text-ink-faint">
          <bdi>{row.detail}</bdi>
        </span>
      </div>
    </div>
  );
}
