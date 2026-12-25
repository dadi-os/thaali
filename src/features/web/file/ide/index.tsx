import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useQueryClient } from "@tanstack/react-query";
import { setOpenTab } from "../../../../contexts/webTab";
import { note } from "../../../../contexts/note";
import { copyText } from "../../../../shared/desktop/clipboard";
import { useMenuAction } from "../../../../shared/desktop/menu";
import { useSize } from "../../../../shared/hooks/useSize";
import { fileHref, parseFileHref } from "../../../../shared/lib/content/fileLink";
import { useDismiss } from "../../../../shared/interaction/dismiss";
import { MENU } from "../../../../shared/motion";
import { Tooltip } from "../../../../shared/overlay/Tooltip";
import type { NasWebTab } from "../../../../types/nas";
import { copyTabLink } from "../../actions";
import { useWebActions } from "../../data/useWebActions";
import { WEB_TREE_KEY } from "../../data/keys";
import { homeOf } from "../../pin";
import { PathPalette } from "../QuickOpen";
import { targetOf } from "../target";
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

const RAIL_KEY = "thaali.ide.rail";
const HIDDEN_KEY = "thaali.ide.hidden";
const RAIL = { min: 180, max: 480, initial: 248 } as const;
/** Under this width the tree is a sheet over the stage instead of a column beside it. */
const COMPACT = 720;
/** How long the place on show must hold before it is sent to the box. */
const PLACE_SYNC_MS = 400;

type RailPref = { open?: boolean; width?: number };

function readRail(): RailPref {
  const saved = localStorage.getItem(RAIL_KEY);
  return saved === null ? {} : (JSON.parse(saved) as RailPref);
}

/**
 * The file tab as an integrated coding IDE (the one thing a file or folder link opens): a condensed tree of the opened folder (or the opened file's folder) in a rail that resizes and folds away (⌘B),
 * and the stage beside it showing a file (a code editor, or the viewer for its format) or the selected folder, with the path as a breadcrumb. Several files are open in the one tab: each keeps its unsaved text,
 * undo history and place while the tab lives, ⌘O goes to a file of the root, Alt-⌘F searches the root, ⌘[ and ⌘] walk the files shown before.
 * The tab's own file keeps its scroll, cursor and mode in the box's view state; what the tab was navigated to is held in this window.
 */
export default function IdeTab({ tab }: { tab: NasWebTab }) {
  const target = targetOf(tab);
  const session = useMemo(() => sessionOf(tab.id, rootOf(target), target.path), [tab.id]);
  const queryClient = useQueryClient();
  const web = useWebActions();
  const openBox = useOpenFile();
  const saveView = useViewStateSaver(tab);
  const initialView = useMemo(() => tab.view_state, [tab.id]);
  const resume = useSyncExternalStore(session.subscribe, session.snapshot);
  useSyncExternalStore(places.subscribe, places.snapshot);
  const [measure, size] = useSize<HTMLDivElement>();
  const [pref, setPref] = useState<RailPref>(readRail);
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDDEN_KEY) === "1");
  const [view, setView] = useState<"files" | "search">("files");
  const [going, setGoing] = useState(false);
  const [following, setFollowing] = useState<string | null>(null);
  const sync = useRef<Sync>(idle);
  const wrote = useRef<ReturnType<typeof setTimeout> | null>(null);
  const compact = size.width > 0 && size.width < COMPACT;
  const railOpen = pref.open ?? !compact;
  const width = Math.min(RAIL.max, Math.max(RAIL.min, pref.width ?? RAIL.initial));
  const treeFocus = useRef<HTMLDivElement>(null);
  const { actionsFor, naming, dialogs } = useEntryActions(session);
  const git = useGit(session.root);

  useEffect(() => {
    const tree = queryClient.getQueryData<NasWebTree>(WEB_TREE_KEY);
    dropSessionsExcept(new Set((tree?.tabs ?? []).map((held) => held.id)));
  }, [queryClient, tab.id]);
  useEffect(() => {
    const link = places.take(tab.id);
    const asked = link === undefined ? null : parseFileHref(link);
    if (asked !== null) {
      session.show(asked.path, asked.line && { line: asked.line.from, endLine: asked.line.to });
    }
  }, [tab.id, session, places.snapshot()]);
  useEffect(() => {
    if (target.line !== undefined && !target.folder) {
      session.show(target.path, { line: target.line.from, endLine: target.line.to });
    }
    // A tab made from a link with a line anchor opens at that line, once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.id]);

  useEffect(() => places.show(tab.id), [tab.id]);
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
      session.show(asked.path, asked.line && { line: asked.line.from, endLine: asked.line.to });
      setFollowing(asked.path);
    }
    // Only a new path from the box can be another device's move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.path]);
  useEffect(() => {
    saveView({ open_files: [...session.docs.keys()], active: session.current, expanded: [...session.expanded] });
    // What the tab has open is sent with the rest of its view state, so another device opens the same files.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume]);
  const namingInTree = session.naming !== null && !(session.naming.kind === "rename" && session.naming.at === "header");
  useEffect(() => {
    if (namingInTree && !railOpen) {
      remember({ ...pref, open: true });
      setView("files");
    }
    // Something named in the tree needs the tree on show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [namingInTree]);
  useEffect(() => {
    if (following === null) {
      return;
    }
    const wait = setTimeout(() => setFollowing(null), 5000);
    return () => clearTimeout(wait);
  }, [following]);

  const remember = (next: RailPref) => {
    setPref(next);
    localStorage.setItem(RAIL_KEY, JSON.stringify(next));
  };
  const toggleRail = () => {
    remember({ ...pref, open: !railOpen });
    setView("files");
  };
  const toggleHidden = () => {
    localStorage.setItem(HIDDEN_KEY, hidden ? "0" : "1");
    setHidden(!hidden);
  };
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const start = event.clientX;
    const from = width;
    const move = (to: globalThis.PointerEvent) => setPref((held) => ({ ...held, open: true, width: from + to.clientX - start }));
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      setPref((held) => {
        localStorage.setItem(RAIL_KEY, JSON.stringify(held));
        return held;
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };
  const nudge = (event: KeyboardEvent) => {
    const step = event.key === "ArrowLeft" ? -16 : event.key === "ArrowRight" ? 16 : 0;
    if (step !== 0) {
      event.preventDefault();
      remember({ ...pref, open: true, width: width + step });
    } else if (event.key === "Enter") {
      remember({ ...pref, open: true, width: RAIL.initial });
    }
  };

  const currentLink = () => fileHref(session.current, places.get(tab.id)?.endsWith("/") === true);
  useMenuAction("file.toggleTree", toggleRail);
  useMenuAction("file.searchInFiles", () => {
    remember({ ...pref, open: true });
    setView("search");
  });
  useMenuAction("file.quickOpen", () => setGoing(true));
  useMenuAction("file.reveal", () => {
    remember({ ...pref, open: true });
    setView("files");
    session.show(session.current);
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
        setOpenTab(null);
      }
    });
  };
  useMenuAction("tab.close", close);
  useMenuAction("tab.updatePinned", () => void web.updatePinned(tab), tab.pinned && homeOf(tab) !== "");

  const ide: Ide = {
    tab,
    session,
    railOpen,
    hidden,
    toggleRail,
    actionsFor,
    naming,
    saveView,
    initialView,
    git,
  };
  const treeActions = (entry: Parameters<typeof actionsFor>[0]) =>
    entry !== null
      ? actionsFor(entry)
      : [
          ...actionsFor(null),
          "separator" as const,
          { id: "ide.hidden", label: "Show hidden files", selected: hidden, keepOpen: true, run: toggleHidden },
          ...(session.above === null ? [] : [{ id: "ide.above", label: "Show the folder above", run: () => session.reroot(session.above!) }]),
        ];
  const rail = (
    <div ref={treeFocus} className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-10 flex-none items-center gap-2 border-b border-rule px-3">
        <Tooltip content={session.root}>
          <button type="button" onClick={() => session.show(session.root)} className="ui-trans min-w-0 flex-1 truncate text-left text-[13px] font-semibold text-ink">
            {session.root.slice(session.root.lastIndexOf("/") + 1)}
          </button>
        </Tooltip>
        {session.above === null ? null : (
          <Tooltip content="Show the folder above">
            <button type="button" aria-label="Show the folder above" onClick={() => session.reroot(session.above!)} className="ui-trans px-1 text-[13px] text-ink-faint hover:text-ink-muted">
              ↑
            </button>
          </Tooltip>
        )}
        <button type="button" aria-pressed={view === "search"} onClick={() => setView(view === "search" ? "files" : "search")} className="ui-trans text-[12px] text-ink-faint hover:text-ink-muted aria-pressed:font-semibold aria-pressed:text-ink">
          Search
        </button>
      </div>
      {view === "search" ? <Search session={session} onClose={() => setView("files")} /> : <Tree session={session} hidden={hidden} actionsFor={treeActions} onOpenInTab={(entry) => void openBox(entry.path, entry.kind === "folder", { background: true })} />}
    </div>
  );

  return (
    <IdeContext.Provider value={ide}>
      <div ref={measure} className="relative flex min-h-0 flex-1" data-testid="ide">
        {railOpen ? (
          <aside aria-label="Files" style={{ width }} className={`flex flex-none flex-col border-r border-rule ${compact ? "absolute inset-y-0 left-0 z-10 bg-bone shadow-[var(--shadow-sheet,0_8px_30px_rgba(0,0,0,.18))]" : ""}`}>
            {rail}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize the file tree"
              aria-valuenow={width}
              aria-valuemin={RAIL.min}
              aria-valuemax={RAIL.max}
              tabIndex={0}
              onPointerDown={drag}
              onKeyDown={nudge}
              onDoubleClick={() => remember({ ...pref, open: true, width: RAIL.initial })}
              className="absolute inset-y-0 -right-1 w-2 cursor-col-resize outline-none hover:bg-[var(--hl-hover)] focus-visible:bg-[var(--hl-on)]"
            />
          </aside>
        ) : null}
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
          <AnimatePresence>
            {going ? (
              <GoToFile
                key="go"
                onClose={() => setGoing(false)}
                palette={
                  <PathPalette
                    root={session.root}
                    recent={session.recent()}
                    onChoose={(path, folder, background) => {
                      if (background) {
                        void openBox(path, folder, { background: true });
                      } else {
                        session.show(path);
                        setGoing(false);
                      }
                    }}
                    onClose={() => setGoing(false)}
                  />
                }
              />
            ) : null}
          </AnimatePresence>
        </section>
      </div>
      {dialogs}
    </IdeContext.Provider>
  );
}

/**
 * Go to File (Cmd-O) drops from the top of the file it is over, not a centred box over the app: the palette under the
 * heading, the file still in view below it. Escape or a press outside leaves it, and the keyboard goes back where it was.
 */
function GoToFile({ palette, onClose }: { palette: ReactNode; onClose: () => void }) {
  const surface = useRef<HTMLDivElement>(null);
  useDismiss({ open: true, onDismiss: onClose, surface, outside: true });
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      requestAnimationFrame(() => {
        if (before?.isConnected === true) {
          before.focus({ preventScroll: true });
        }
      });
    };
  }, []);
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex justify-center px-4 pt-2">
      <motion.div ref={surface} role="dialog" aria-label="Go to a file" {...MENU} style={{ transformOrigin: "top center" }} className="popover-glass pointer-events-auto w-[620px] max-w-full overflow-hidden rounded-[16px]">
        {palette}
      </motion.div>
    </div>
  );
}
