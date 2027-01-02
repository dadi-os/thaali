import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { note } from "../../../../contexts/note";
import { copyText } from "../../../../shared/desktop/clipboard";
import { useMenuAction } from "../../../../shared/desktop/menu";
import { useSize } from "../../../../shared/hooks/useSize";
import { fileHref, parseFileHref } from "../../../../shared/lib/content/fileLink";
import { folderDropKey } from "../fileDrag";
import { Tooltip } from "../../../../shared/overlay/Tooltip";
import { IconButton } from "../../../../shared/ui/Button";
import { Splitter, useSplit, type SplitBounds } from "../../../../shared/ui/Splitter";
import type { NasWebTab } from "../../../../types/nas";
import { copyTabLink } from "../../actions";
import { useWebActions } from "../../data/useWebActions";
import { WEB_TREE_KEY } from "../../data/keys";
import { leaveTab } from "../../paging";
import { homeOf, viewNow } from "../../pin";
import { targetOf } from "../target";
import { useEntry } from "../useEntry";
import { useOpenFile } from "../useOpenFile";
import { places } from "../places";
import { deviceId, flushed, follows, idle, navigated, type Sync } from "../sync";
import { useViewStateSaver } from "../viewState";
import { useGit } from "../git/useGit";
import { IdeContext, type Ide } from "./context";
import { rootOf } from "./model";
import { Search } from "./Search";
import { dropSessionsExcept, sessionOf } from "./session";
import { Stage } from "./Stage";
import { Tree } from "./Tree";
import { useEntryActions } from "./useEntryActions";
import type { NasWebTree } from "../../../../types/nas";

const RAIL_KEY = "thaali.ide.rail.width";
const HIDDEN_KEY = "thaali.ide.hidden";
/** The file tree's width in a tab of `container` px: it always stands beside the stage, and leaves it at least half of a narrow tab. */
const railBounds = (container: number): SplitBounds => {
  const max = Math.max(140, Math.min(560, Math.round(container / 2)));
  return { min: Math.min(180, max), max, fallback: Math.min(264, max) };
};
/** How long the place on show must hold before it is sent to the box. */
const PLACE_SYNC_MS = 400;

/**
 * The file tab as an integrated coding IDE (the one thing a file or folder link opens): a condensed tree of the opened folder (or the opened file's folder) in a rail that is always there and resizes by its edge,
 * and the stage beside it showing a file (a code editor, or the viewer for its format) or the selected folder, with the path as a breadcrumb. Several files are open in the one tab: each keeps its unsaved text,
 * undo history and place while the tab lives, the address bar goes to a file of the root, Alt-⌘F searches the root, ⌘[ and ⌘] walk the files shown before.
 * The tree is where the tab is: moving in it moves the stage, the tab's name and what a pinned tab has drifted from. The stage can look around below without moving any of them.
 * The tab's own file keeps its scroll, cursor and mode in the box's view state; what the tab was navigated to is held in this window.
 */
export default function IdeTab({ tab }: { tab: NasWebTab }) {
  const target = targetOf(tab);
  // The session is made once per tab, in the view the box holds for it.
  const session = useMemo(() => sessionOf(tab.id, rootOf(target), target.path, viewNow(tab)), [tab.id]);
  const queryClient = useQueryClient();
  const web = useWebActions();
  const openBox = useOpenFile();
  const saveView = useViewStateSaver(tab);
  const initialView = useMemo(() => tab.view_state, [tab.id]);
  const resume = useSyncExternalStore(session.subscribe, session.snapshot);
  useSyncExternalStore(places.subscribe, places.snapshot);
  const [measure, size] = useSize<HTMLDivElement>();
  const rail = useSplit({ storageKey: RAIL_KEY, container: size.width || window.innerWidth, bounds: railBounds });
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDDEN_KEY) === "1");
  const [view, setView] = useState<"files" | "search">("files");
  const [following, setFollowing] = useState<string | null>(null);
  const sync = useRef<Sync>(idle);
  const wrote = useRef<ReturnType<typeof setTimeout> | null>(null);
  const treeFocus = useRef<HTMLDivElement>(null);
  const { actionsFor, naming, uploads, dialogs } = useEntryActions(session);
  const git = useGit(session.root);
  const onShow = useEntry(session.current);

  useEffect(() => {
    const tree = queryClient.getQueryData<NasWebTree>(WEB_TREE_KEY);
    dropSessionsExcept(new Set((tree?.tabs ?? []).map((held) => held.id)));
  }, [queryClient, tab.id]);
  useEffect(() => {
    const request = places.take(tab.id);
    const asked = request === undefined ? null : parseFileHref(request.link);
    if (asked !== null) {
      session.visit(asked, asked.path === session.place ? session.root : rootOf(asked));
      if (request?.view !== undefined && !asked.folder) {
        session.setView(asked.path, request.view);
      }
    }
  }, [tab.id, session, places.snapshot()]);
  useEffect(() => {
    if (target.line !== undefined && !target.folder) {
      session.look(target.path, { line: target.line.from, endLine: target.line.to });
    }
    // A tab made from a link with a line anchor opens at that line, once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.id]);

  useEffect(() => places.show(tab.id), [tab.id]);
  const placeLink = fileHref(session.place, session.place === session.root);
  useEffect(() => places.set(tab.id, placeLink), [tab.id, placeLink]);
  const shownLink = places.get(tab.id);
  useEffect(() => {
    if (shownLink === undefined || shownLink === tab.path) {
      return;
    }
    sync.current = navigated(sync.current);
    if (wrote.current !== null) {
      clearTimeout(wrote.current);
    }
    wrote.current = setTimeout(() => {
      wrote.current = null;
      sync.current = flushed(sync.current, shownLink);
      web.setPlace(tab.id, shownLink);
    }, PLACE_SYNC_MS);
    // The place is sent once it has held still; the tab's own path is what the box last said.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownLink]);
  useEffect(() => {
    const arrived = tab.path;
    const asked = arrived === undefined ? null : parseFileHref(arrived);
    if (arrived !== undefined && asked !== null && shownLink !== undefined && follows(sync.current, shownLink, arrived, tab.by, deviceId())) {
      session.visit(asked);
      setFollowing(asked.path);
    }
    // Only a new path from the box can be another device's move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.path]);
  // The view of the file the tab is at is part of where the tab is: it is told to the box the moment it changes, so a pin made next keeps it and another device opens the same way.
  const placeView = session.viewOf(session.place);
  useEffect(() => {
    if (viewNow(tab) !== placeView) {
      saveView({ mode: placeView }, true);
    }
    // Only a view turned to here, or a place moved to here, is news for the box.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeView, session.place]);
  useEffect(() => {
    // Another device turned the file over: this one follows. This device's own writes come back named as its own and are left alone, like its moves.
    if (tab.by !== undefined && tab.by !== deviceId()) {
      session.setView(session.place, viewNow(tab));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.view_state?.mode]);
  useEffect(() => {
    saveView(session.viewState());
    // What the tab has open is sent with the rest of its view state, so another device opens the same files.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume]);
  const namingInTree = session.naming !== null && !(session.naming.kind === "rename" && session.naming.at === "header");
  useEffect(() => {
    if (namingInTree) {
      setView("files");
    }
    // Something named in the tree needs the tree on show.
  }, [namingInTree]);
  useEffect(() => {
    if (following === null) {
      return;
    }
    const wait = setTimeout(() => setFollowing(null), 5000);
    return () => clearTimeout(wait);
  }, [following]);

  const toggleHidden = () => {
    localStorage.setItem(HIDDEN_KEY, hidden ? "0" : "1");
    setHidden(!hidden);
  };
  const currentLink = () => fileHref(session.current, onShow.state.kind === "ready" && onShow.state.data.kind === "folder");
  useMenuAction("file.searchInFiles", () => setView("search"));
  useMenuAction("file.reveal", () => {
    setView("files");
    session.uncover(session.current);
    setTimeout(() => treeFocus.current?.querySelector<HTMLElement>("[role=tree]")?.focus());
  });
  useMenuAction("tab.copyLink", () => void copyText(session.current).then(() => note("Path copied")));
  useMenuAction("file.copyLink", () => void copyText(currentLink()).then(() => note("File link copied")));
  useMenuAction("tab.copyTabLink", () => void copyTabLink(tab.id));
  useMenuAction("tab.back", () => void session.go(-1), session.canBack);
  useMenuAction("tab.forward", () => void session.go(1), session.canForward);
  const close = () => {
    void (session.flusher?.() ?? Promise.resolve()).then(() => {
      if (session.unsaved().length === 0) {
        places.hide(tab.id);
        leaveTab(tab, queryClient.getQueryData<NasWebTree>(WEB_TREE_KEY), true);
      }
    });
  };
  useMenuAction("tab.close", close);
  useMenuAction("tab.updatePinned", () => void web.updatePinned(tab), tab.pinned && homeOf(tab) !== "");

  const ide: Ide = {
    tab,
    session,
    hidden,
    close,
    actionsFor,
    naming,
    saveView,
    initialView,
    git,
    uploads,
  };
  const treeActions = (entry: Parameters<typeof actionsFor>[0]) =>
    entry !== null
      ? actionsFor(entry, "tree", true)
      : [
          ...actionsFor(null),
          "separator" as const,
          { id: "ide.hidden", label: "Show hidden files", icon: "eye" as const, selected: hidden, keepOpen: true, run: toggleHidden },
          ...(session.above === null ? [] : [{ id: "ide.above", label: "Go to the folder above", icon: "folderOpen" as const, run: () => session.enter(session.above!) }]),
        ];
  const files = (
    <div ref={treeFocus} className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-11 flex-none items-center gap-0.5 border-b border-rule pr-2 pl-3">
        <Tooltip content={session.root}>
          <button type="button" data-drop={folderDropKey(session.root)} onClick={() => session.enter(session.root)} className="ui-trans min-w-0 truncate text-left text-[13px] font-semibold text-ink">
            {session.root.slice(session.root.lastIndexOf("/") + 1)}
          </button>
        </Tooltip>
        <span className="flex-1" />
        {session.above === null ? null : <IconButton icon="chevDown" className="rotate-180" label="Go to the folder above" size={28} iconSize={14} onClick={() => session.enter(session.above!)} />}
        <IconButton icon="search" label="Search the text inside files" shortcut="mod+alt+f" size={28} iconSize={14} selected={view === "search"} onClick={() => setView(view === "search" ? "files" : "search")} />
      </div>
      {view === "search" ? <Search session={session} onClose={() => setView("files")} /> : <Tree session={session} hidden={hidden} actionsFor={treeActions} onOpenInTab={(entry) => void openBox(entry.path, entry.kind === "folder", { background: true })} />}
    </div>
  );

  return (
    <IdeContext.Provider value={ide}>
      <div ref={measure} className="relative flex min-h-0 flex-1" data-testid="ide">
        <aside aria-label="Files" style={{ width: rail.width }} className="relative flex flex-none flex-col border-r border-rule">
          {files}
          <Splitter split={rail} label="Resize the file tree" />
        </aside>
        <section aria-label="File" className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          {following === null ? null : (
            <div role="status" className="flex h-8 flex-none items-center gap-3 border-b border-rule bg-[var(--sage-fill)] px-4 text-[12.5px] text-ink-muted">
              <span className="min-w-0 flex-1 truncate">Moved here from another device: {following.slice(following.lastIndexOf("/") + 1)}</span>
              <button type="button" onClick={() => setFollowing(null)} className="ui-trans flex-none text-ink-faint hover:text-ink-muted">
                Dismiss
              </button>
            </div>
          )}
          <Stage />
        </section>
      </div>
      {dialogs}
    </IdeContext.Provider>
  );
}
