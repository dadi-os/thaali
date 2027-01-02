import { useDesktopUpdate } from "../../../shared/desktop/useDesktopUpdate";
import { Button } from "../../../shared/ui/Button";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useLocation } from "react-router-dom";
import { useMountFlash } from "../../../shared/diagnostics/flash";
import { getBlankPage, getOpenTab, setOpenTab, subscribeOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { useRetained } from "../../../shared/hooks/useRetained";
import { PAGE } from "../../../shared/motion";
import type { NasWebTab, NasWebTabKind, NasWebTree } from "../../../types/nas";
import { useWebTree } from "../data/useWebTree";
import { webOutbox } from "../data/webOutbox";
import { infoOf, kindOf } from "../kinds";
import { isSystemOwned, tabName, visualTabs } from "../tree";
import { useTabSelect } from "./useTabSelect";
import { LocalViewer } from "../local/LocalViewer";
import { useLocalEngine } from "../local/useLocalEngine";
import { coversWindow, getTabFullscreen } from "../local/fullscreen";
import { leaveBlank } from "../paging";
import { useChords } from "../../../shared/interaction/shortcuts";
import { useFullscreen } from "../local/useFullscreen";
import { Viewer } from "./Viewer";
import { FileTab } from "../file";
import { TabStage } from "../command/stage";
import { useBlankKeys, useTabKeys } from "./useTabKeys";
import { ErrorBoundary } from "../../../shared/states/ErrorBoundary";
import { TerminalTab } from "../terminal";
import { PaneField } from "../composed/PaneField";
import { composedOf, composedProblem, isComposed, panesOf } from "../composed/model";
import { focusedPane, getView, setFocusedPane, subscribeView } from "../composed/view";

const ESCAPE = ["escape"];

/** What the region shows: a tab, or the blank page (`tab` null), whose `id` is the one the tab made from it will carry. */
type Page = { id: string; tab: NasWebTab | null; workspace: string; after?: string };

/**
 * The open tab, Ankur's or an agent's, or the blank page, as a region of the main area beside the sidebar and over whatever page the app is on, which stays where it was; the conversation rail and the sidebar stay usable.
 * It carries the tint of the tab's workspace (an agent's tab the gray of the Agents area), and goes when the route changes or the tab is closed, expires or is removed (and says so).
 * In full screen (`local/fullscreen.ts`) the same region covers the whole window.
 */
export function PageRegion() {
  useMountFlash("page-region");
  const id = useSyncExternalStore(subscribeOpenTab, getOpenTab);
  const blank = useSyncExternalStore(subscribeOpenTab, getBlankPage);
  useLocalEngine();
  const { query } = useWebTree();
  const tree = query.data ?? null;
  const asked = id === null || tree === null ? null : (tree.tabs.find((candidate) => candidate.id === id) ?? null);
  // A pane has no view of its own: asked for (a link to it, a row of the bar's list), the composed tab it is in is shown, with the focus on it.
  const within = asked === null || tree === null ? undefined : composedOf(tree, asked);
  const tab = within ?? asked;
  useEffect(() => {
    if (within !== undefined && asked !== null) {
      setFocusedPane(within.id, asked.id);
      setOpenTab(within.id);
    }
  }, [within, asked]);
  const { pathname } = useLocation();
  useEffect(() => {
    // A box tab on its way to another workspace is reopened under a new id, and its old one can leave the tree before the answer names the new one: it is not closed.
    // Nor is a composed tab that ended when its last pane but one was taken out: the tab left is shown in its place.
    if (id !== null && tree !== null && tab === null && !webOutbox.shown().some((op) => (op.kind === "move" || op.kind === "removePane") && op.id === id)) {
      setOpenTab(null);
      pushToast({ key: "web-tab-gone", tone: "info", title: "That tab was closed" });
    }
  }, [id, tree, tab]);
  useEffect(() => {
    setOpenTab(null);
  }, [pathname]);
  const blankIn = id === null && blank !== null && tree !== null && tree.workspaces.some((workspace) => workspace.id === blank.workspace) ? blank : null;
  const page = useMemo<Page | null>(() => (tab !== null ? { id: tab.id, tab, workspace: tab.workspace_id } : blankIn !== null ? { ...blankIn, tab: null } : null), [tab, blankIn]);
  const shown = useRetained(page);
  const held = useRetained(tree);
  const shownTab = shown?.tab ?? null;
  const agent = shown !== null && held !== null && isSystemOwned(held, shown.workspace);
  // Full screen is the region's, whatever it shows (`useFullscreen`); only a page showing an element of its own full screen covers the app, which stays mounted under it.
  const fullscreen = useFullscreen(id, page !== null);
  const taken = shownTab !== null && held !== null && (isComposed(shownTab) ? panesOf(held, shownTab) : [shownTab]).some((one) => one.where === "local" && coversWindow(fullscreen, one.id));
  return (
    <AnimatePresence>
      {page === null || tree === null || shown === null || held === null ? null : (
        <motion.div key="page" {...PAGE} initial={shownTab === null || shownTab.where === "local" ? false : PAGE.initial} data-region="page" className="web-region" data-fullscreen={taken ? "page" : undefined} data-agent={agent ? "" : undefined} role="region" aria-label={shownTab === null ? "Blank tab" : `${regionWords(shownTab)}: ${tabName(shownTab)}`}>
          <PageSurface page={shown} tree={held} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** What the region says it shows: "Browser" for a page, else the kind. */
const regionWords = (tab: NasWebTab) => {
  const kind = kindOf(tab);
  return kind === null || kind === "web" ? "Browser" : infoOf(kind).name;
};

/**
 * What the region shows, on the one stage (`command/stage.tsx`): its header and its bar are the same objects for the blank page, a page, a file and a terminal, so a tab made from the blank page
 * changes surface here, under the id the blank page held for it, while its bar travels into the header.
 */
function PageSurface({ page, tree }: { page: Page; tree: NasWebTree }) {
  const tab = page.tab;
  const view = useSyncExternalStore(subscribeView, getView);
  const composed = tab !== null && isComposed(tab);
  // A composed tab's header and bar are those of the pane with the focus.
  const on = tab === null || !composed ? tab : composedProblem(tree, tab) !== null ? undefined : panesOf(tree, tab).find((pane) => pane.id === focusedPane(tab, view));
  if (tab !== null && on === undefined) {
    return (
      <>
        <TabKeys tab={tab} tree={tree} />
        <p role="alert" className="flex min-h-0 flex-1 items-center justify-center p-6 text-center text-[14px] text-ink-muted">
          This composed tab could not be read
        </p>
      </>
    );
  }
  if (tab !== null && !composed && (tab.where === "unsupported" || tab.state === "unsupported" || !["file", "terminal", "web"].includes(tab.kind))) {
    return (
      <>
        <TabKeys tab={tab} tree={tree} />
        <UnsupportedTab kind={tab.kind} />
      </>
    );
  }
  return (
    <ErrorBoundary label={tab === null ? "The blank page" : "This tab"}>
      <TabStage {...(tab === null || on === null || on === undefined ? { tab: null, id: page.id, workspace: page.workspace, after: page.after } : composed ? { tab: on, whole: tab } : { tab })} tree={tree}>
        {tab === null ? (
          <BlankSurface page={page} tree={tree} />
        ) : (
          <>
            <TabKeys tab={tab} tree={tree} />
            <PaneField host={tab} tree={tree} surface={(pane) => surfaceOf(pane, tree)} />
          </>
        )}
      </TabStage>
    </ErrorBoundary>
  );
}

/** The surface of one tab: a file, a shell, a page of this device or a page on the box. */
function surfaceOf(tab: NasWebTab, tree: NasWebTree) {
  return tab.kind === "file" ? <FileTab tab={tab} /> : tab.kind === "terminal" ? <TerminalTab key={tab.id} tab={tab} tree={tree} /> : tab.where === "local" ? <LocalViewer tab={tab} tree={tree} /> : <Viewer tab={tab} tree={tree} />;
}

/** The menu items every kind of tab answers alike (see {@link useTabKeys}). */
function TabKeys({ tab, tree }: { tab: NasWebTab; tree: NasWebTree }) {
  useTabKeys(tab, tree);
  return null;
}

/**
 * The blank page has no surface of its own: the stage's bar over the leaves is the page. It is no tab, so Unload Tab and Delete Tab have nothing to act on and are dark; Hide Tab leaves it, and so
 * does Escape wherever the keyboard is once nothing else has a use for the key (the bar with the keyboard peels its own layers first, then leaves it itself), and Select, Next, Previous and Reopen work in the workspace it would make one in (see {@link useBlankKeys}).
 */
function BlankSurface({ page, tree }: { page: Page; tree: NasWebTree }) {
  useBlankKeys(page, tree);
  useChords(ESCAPE, () => leaveBlank(tree), (_, event) => !event.defaultPrevented && !event.isComposing && !event.repeat && !getTabFullscreen() && !(event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]") !== null));
  useTabSelect(visualTabs(tree, page.workspace));
  return <h1 className="sr-only">Blank tab</h1>;
}

/** What a tab of each kind this version has no surface for is called in the sentence that says so. */
const KIND_WORDS: Partial<Record<NasWebTabKind, string>> = { session: "helper session" };

/** A tab of a kind, state or place this version of Dadi cannot show: it says so, never an empty page, and the way forward is the update. */
function UnsupportedTab({ kind }: { kind: NasWebTabKind }) {
  const { check } = useDesktopUpdate("viewer");
  const words = KIND_WORDS[kind];
  return (
    <div role="alert" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <span className="text-[15px] font-semibold text-ink">{words === undefined ? "This tab is not supported by this version of Dadi" : `This version of Dadi can’t open ${words} tabs yet`}</span>
      <span className="text-[13px] text-ink-muted">This version of Dadi is out of date.</span>
      <Button tone="sage" size="md" pill onClick={check}>
        Update
      </Button>
    </div>
  );
}
