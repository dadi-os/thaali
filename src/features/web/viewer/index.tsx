import { useDesktopUpdate } from "../../../shared/desktop/useDesktopUpdate";
import { Button } from "../../../shared/ui/Button";
import { useEffect, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useLocation } from "react-router-dom";
import { useMountFlash } from "../../../shared/diagnostics/flash";
import { getOpenTab, setOpenTab, subscribeOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { useRetained } from "../../../shared/hooks/useRetained";
import { PAGE } from "../../../shared/motion";
import type { NasWebTab, NasWebTabKind, NasWebTree } from "../../../types/nas";
import { useWebTree } from "../data/useWebTree";
import { webOutbox } from "../data/webOutbox";
import { infoOf, kindOf } from "../kinds";
import { isSystemOwned, tabName } from "../tree";
import { LocalViewer } from "../local/LocalViewer";
import { useLocalEngine } from "../local/useLocalEngine";
import { coversTitleBar, takesWindow } from "../local/fullscreen";
import { useFullscreen } from "../local/useFullscreen";
import { Viewer } from "./Viewer";
import { FileTab } from "../file";
import { NewTab } from "../newtab";
import { useTabKeys } from "../useTabKeys";
import { ErrorBoundary } from "../../../shared/states/ErrorBoundary";
import { TerminalTab } from "../terminal";

/**
 * The open tab, Ankur's or an agent's, as a region of the main area beside the sidebar and over whatever page the app is on, which stays where it was; the conversation rail and the sidebar stay usable.
 * It carries the tint of the tab's workspace (an agent's tab the gray of the Agents area), and goes when the route changes or the tab is closed, expires or is removed (and says so).
 * In full screen (`local/fullscreen.ts`) the same region covers the whole window.
 */
export function PageRegion() {
  useMountFlash("page-region");
  const id = useSyncExternalStore(subscribeOpenTab, getOpenTab);
  useLocalEngine();
  const { query } = useWebTree();
  const tree = query.data ?? null;
  const tab = id === null || tree === null ? null : (tree.tabs.find((candidate) => candidate.id === id) ?? null);
  const { pathname } = useLocation();
  useEffect(() => {
    // A box tab on its way to another workspace is reopened under a new id, and its old one can leave the tree before the answer names the new one: it is not closed.
    if (id !== null && tree !== null && tab === null && !webOutbox.shown().some((op) => op.kind === "move" && op.id === id)) {
      setOpenTab(null);
      pushToast({ key: "web-tab-gone", tone: "info", title: "That tab was closed" });
    }
  }, [id, tree, tab]);
  useEffect(() => {
    setOpenTab(null);
  }, [pathname]);
  const shown = useRetained(tab);
  const held = useRetained(tree);
  const agent = shown !== null && held !== null && isSystemOwned(held, shown.workspace_id);
  // A local page can have the whole window (tab full screen, or a video's own): the region then covers the app, which stays mounted under it.
  const fullscreen = useFullscreen(id, tab !== null && tab.where === "local" && tab.state !== "unsupported");
  const taken = shown !== null && shown.where === "local" && takesWindow(fullscreen, shown.id);
  return (
    <AnimatePresence>
      {tab === null || tree === null || shown === null || held === null ? null : (
        <motion.div key="page" {...PAGE} initial={shown.where === "local" || shown.kind === "new" ? false : PAGE.initial} data-region="page" className="web-region" data-fullscreen={taken ? (coversTitleBar(fullscreen, shown.id) ? "page" : "tab") : undefined} data-agent={agent ? "" : undefined} role="region" aria-label={shown.kind === "new" ? tabName(shown) : `${regionWords(shown)}: ${tabName(shown)}`}>
          <TabSurface tab={shown} tree={held} />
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

/** The surface of the open tab, by its kind, with the menu items every kind answers alike. A new tab that becomes something changes surface here, under the same id. */
function TabSurface({ tab, tree }: { tab: NasWebTab; tree: NasWebTree }) {
  useTabKeys(tab, tree);
  if (tab.where === "unsupported" || tab.state === "unsupported") {
    return <UnsupportedTab kind={tab.kind} />;
  }
  switch (tab.kind) {
    case "new":
      return (
        <ErrorBoundary label="The new tab page">
          <NewTab key={tab.id} tab={tab} tree={tree} />
        </ErrorBoundary>
      );
    case "file":
      return <FileTab tab={tab} />;
    case "terminal":
      return <TerminalTab key={tab.id} tab={tab} tree={tree} />;
    case "web":
      return tab.where === "local" ? <LocalViewer tab={tab} tree={tree} /> : <Viewer tab={tab} tree={tree} />;
    default:
      return <UnsupportedTab kind={tab.kind} />;
  }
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
