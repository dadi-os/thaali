import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { setOpenTab } from "../../../contexts/webTab";
import { openAgent } from "../../../contexts/chat";
import { pushToast } from "../../../contexts/toasts";
import { isMeshOnline, nas } from "../../../shared/api";
import { ApiError } from "../../../shared/api/errors";
import { useFoundFiles } from "../../../shared/components/Files";
import { CandidateLine, GroupHeading } from "../../../shared/components/LinkMenu/CandidateLine";
import { focusApp } from "../../../shared/desktop/browser";
import { runMenuAction, useMenuAction } from "../../../shared/desktop/menu";
import { useConnection } from "../../../shared/hooks/useConnection";
import { agentsQueryOptions } from "../../../shared/hooks/useEvents";
import { nearEnd, useListNav } from "../../../shared/interaction/useListNav";
import { useSettledEnter } from "../../../shared/interaction/useSettledEnter";
import { startSwitch } from "../../../shared/diagnostics/flash";
import { homePath } from "../../../shared/components/LinkMenu/candidates";
import { failureProps } from "../../../shared/lib/ux/moduleState";
import { IconButton } from "../../../shared/ui/Button";
import { Icon } from "../../../shared/ui/Icon";
import { useSearchEngine } from "../address";
import { failureWords, useWebActions } from "../data/useWebActions";
import { placeFileTab } from "../file/open";
import type { FileTarget } from "../file/target";
import { neighbourAfterClose } from "../paging";
import { visualTabs } from "../tree";
import { askFor, drawnFromBox, newTabRows, readQuery, type Action } from "./rows";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

/** Props of {@link NewTab}. */
export type NewTabProps = {
  tree: NasWebTree;
  /** The new tab on show; it becomes whatever is chosen. */
  tab: NasWebTab;
};

/** Makes the file or folder unless something already has the path (the search leaves out dot files and dependencies, and nothing there may be written over), and says what is there now. */
async function createAt(path: string, folder: boolean): Promise<FileTarget> {
  try {
    const held = await nas.statFile(path);
    return { path, folder: held.kind === "folder" };
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) {
      throw error;
    }
  }
  if (folder) {
    await nas.makeFolder(path);
  } else {
    await nas.writeFile(path, "");
  }
  return { path, folder };
}

/**
 * The surface of a new tab, and the one way to make or reach anything: a single field whose first row is always what Enter does, shown in words under the list (the grammar is `readQuery`'s). Enter turns the
 * tab itself into what is chosen (a page, file, folder or terminal, in its place in the sidebar) or switches to a tab that is already open and takes this one away; Cmd or Ctrl with Enter keeps it and opens
 * beside it. Arrows and Tab move, Escape clears, then leaves the field. Enter acts at once on a first row this device already holds (an address, a search, an open tab, an agent, a kind); it waits for the box
 * only while the first row is one of the box's and the box has not answered for the text typed, and the page says it is looking meanwhile. Making a file or folder waits for the box, which decides whether something is there already, and the line under the list says so.
 */
export function NewTab({ tree, tab }: NewTabProps) {
  const engine = useSearchEngine();
  const web = useWebActions();
  const { state: connection } = useConnection();
  const agents = useQuery({ ...agentsQueryOptions, enabled: isMeshOnline(connection) });
  const [query, setQuery] = useState("");
  const reading = useMemo(() => readQuery(query), [query]);
  const files = useFoundFiles(askFor(reading));
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  /** The text an Enter is being held for, until the box has answered for it. */
  const [heldFor, setHeldFor] = useState<string | null>(null);
  /** The path being made, from the key press until the box has answered; a second press makes nothing more. */
  const [creating, setCreating] = useState<string | null>(null);
  const creatingNow = useRef(false);
  const rows = useMemo(() => newTabRows(reading, { tree, tab, agents: agents.data ?? [], entries: files.entries, looking: files.looking, engine }), [reading, tree, tab, agents.data, files.entries, files.looking, engine]);

  useEffect(() => {
    let current = true;
    void focusApp()
      .catch(() => undefined)
      .then(() => requestAnimationFrame(() => current && field.current?.focus()));
    return () => {
      current = false;
    };
  }, []);
  useMenuAction("tab.openLocation", () => {
    field.current?.focus();
    field.current?.select();
  });
  useMenuAction("tab.close", () => {
    const next = neighbourAfterClose(visualTabs(tree, tab.workspace_id), tab.id);
    void web.deleteTab(tab).then(() => setOpenTab(next));
  });

  /** Opens a tab beside this one and shows it. */
  const beside = async (made: Promise<NasWebTab>) => setOpenTab((await made).id);
  const openTab = async (id: string, keep: boolean) => {
    setOpenTab(id);
    if (!keep) {
      await web.deleteTab(tab);
    }
  };
  const openPath = async (target: FileTarget, keep: boolean) => {
    const { tab: held } = placeFileTab(tree, tab.workspace_id, target, tab.id);
    if (held !== null) {
      await openTab(held.id, keep);
    } else if (keep) {
      await beside(web.createFileTab(tab.workspace_id, target, { after: tab.id }));
    } else {
      await web.become(tab, { kind: "file", target });
    }
  };
  const run = async (action: Action, keep: boolean) => {
    switch (action.kind) {
      case "complete":
        setQuery(action.text);
        field.current?.focus();
        return;
      case "agent":
        openAgent(action.id);
        return;
      case "tab":
        await openTab(action.id, keep);
        return;
      case "path":
        await openPath({ path: action.path, folder: action.folder }, keep);
        return;
      case "create":
        creatingNow.current = true;
        setCreating(`${homePath(action.path)}${action.folder ? "/" : ""}`);
        try {
          await openPath(await createAt(action.path, action.folder), keep);
        } finally {
          creatingNow.current = false;
          setCreating(null);
        }
        return;
      case "address":
        await (keep ? beside(web.createTab(tab.workspace_id, action.url, tab.id)) : web.become(tab, { kind: "web", url: action.url }));
        return;
      case "terminal":
        await (keep ? beside(web.createTerminal(tab.workspace_id, { after: tab.id }, action.cwd)) : web.become(tab, { kind: "terminal", cwd: action.cwd }));
    }
  };
  const choose = (index: number, keep: boolean) => {
    const row = rows[index];
    if (row !== undefined && !(row.action.kind === "create" && creatingNow.current)) {
      // This tab becoming what was chosen is a switch to it: the time from here to its page being up is logged as one.
      if (!keep && row.action.kind !== "complete" && row.action.kind !== "agent" && row.action.kind !== "tab") {
        startSwitch(tab.id);
      }
      void run(row.action, keep).catch((error) => pushToast({ key: "newtab-open", tone: "error", title: "Couldn’t do that", body: failureWords(error) }));
    }
  };

  const nav = useListNav(rows.length, query, choose);
  const first = rows[0];
  const answered = files.settled || (first !== undefined && !drawnFromBox(first));
  const waits = useSettledEnter(answered, query, (keep) => choose(0, keep));
  const holding = heldFor === query && !answered;
  useEffect(() => {
    if (nav.active === 0) {
      list.current?.scrollTo?.({ top: 0 });
    } else {
      list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
    }
    // Rows that arrive below, as he scrolls, leave the list where it is.
  }, [nav.active, query]);

  const empty = rows.length === 0;
  const status =
    files.status === "offline" && (empty || askFor(reading) !== null) ? { text: "Files appear when dadi is reachable.", tone: "muted" }
    : files.status === "failed" ? { text: `Your files didn’t load. ${failureProps(files.error).detail}`, tone: "error" }
    : holding || (files.looking && (empty || files.indexing)) ? { text: "Looking…", tone: "muted" }
    : empty && !(reading.mode === "search" && reading.text === "") ? { text: "Nothing matches.", tone: "muted" }
    : null;
  const next = rows[nav.active];

  return (
    <div className="absolute inset-0 flex flex-col bg-[var(--bone)]" data-new-tab="">
      <IconButton icon="close" label="Close tab" iconSize={16} className="absolute top-1.5 right-2" onClick={() => void runMenuAction("tab.close")} />
      <div className="mx-auto flex min-h-0 w-full max-w-[640px] flex-1 flex-col gap-2 px-6 pt-12 pb-4">
        <h1 className="sr-only">New tab</h1>
        <label className="flex h-11 flex-none items-center gap-3 rounded-[12px] bg-sage-fill px-3.5 text-ink-muted ui-trans focus-within:bg-[var(--hl-on)]">
          <Icon name="search" size={16} />
          <input
            ref={field}
            role="combobox"
            aria-expanded
            aria-controls="new-tab-list"
            aria-activedescendant={empty ? undefined : `new-tab-${nav.active}`}
            aria-label="Search, go to an address, open or make anything"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            data-selectable
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Tab" && !empty) {
                event.preventDefault();
                nav.setActive((nav.active + (event.shiftKey ? -1 : 1) + rows.length) % rows.length);
              } else if (event.key === "Escape") {
                if (query === "") {
                  field.current?.blur();
                } else {
                  setQuery("");
                }
              } else if (waits(event, nav.active)) {
                setHeldFor(query);
              } else {
                nav.onKeyDown(event);
              }
            }}
            placeholder="Search, or type an address"
            className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-faint"
          />
        </label>
        <div ref={list} id="new-tab-list" role="listbox" aria-label="Results" onScroll={(event) => nearEnd(event.currentTarget) && files.loadMore()} className="scroll flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
          {rows.map((row, index) => (
            <div key={row.key} className="flex-none">
              <GroupHeading group={row.group} previous={rows[index - 1]?.group} />
              <div
                id={`new-tab-${index}`}
                role="option"
                aria-selected={nav.active === index}
                onPointerMove={() => nav.setActive(index)}
                onClick={(event) => choose(index, event.metaKey || event.ctrlKey)}
                className={`flex h-9 cursor-default items-center gap-3 rounded-[10px] px-3 text-[14px] text-ink ${nav.active === index ? "bg-[var(--hl-on)]" : ""}`}
              >
                <CandidateLine mark={row.mark} label={row.label} at={row.at} detail={row.detail} detailIsPath={row.detailIsPath} />
              </div>
            </div>
          ))}
          {status === null ? null : (
            <p role="status" className={`px-3 pt-3 text-[12.5px] ${status.tone === "error" ? "text-error" : "text-ink-faint"}`}>
              {status.text}
            </p>
          )}
        </div>
        <p className="flex h-6 flex-none items-center gap-3 px-3 text-[12px] text-ink-faint" aria-live="polite">
          {creating !== null ? (
            <span className="min-w-0 flex-1 truncate">Creating {creating}…</span>
          ) : next === undefined ? (
            <span>Type to search · <kbd className="font-sans">/</kbd> path · <kbd className="font-sans">@</kbd> agent · <kbd className="font-sans">:</kbd> kind</span>
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate">↵ {next.enter}</span>
              {next.action.kind === "complete" || next.action.kind === "agent" ? null : <span className="flex-none">⌘↵ keep this tab</span>}
            </>
          )}
        </p>
      </div>
    </div>
  );
}
