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
import { useWebTree } from "../data/useWebTree";
import { isSystemOwned, tabName } from "../tree";
import { tintOf } from "../workspaceLook";
import { LocalViewer } from "../local/LocalViewer";
import { useLocalEngine } from "../local/useLocalEngine";
import { takesWindow } from "../local/fullscreen";
import { useFullscreen } from "../local/useFullscreen";
import { Viewer } from "./Viewer";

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
    if (id !== null && tree !== null && tab === null) {
      setOpenTab(null);
      pushToast({ key: "web-tab-gone", tone: "info", title: "That tab was closed" });
    }
  }, [id, tree, tab]);
  useEffect(() => {
    setOpenTab(null);
  }, [pathname]);
  const shown = useRetained(tab);
  const held = useRetained(tree);
  const workspace = (shown === null ? undefined : held?.workspaces.find((candidate) => candidate.id === shown.workspace_id)) ?? null;
  const agent = shown !== null && held !== null && isSystemOwned(held, shown.workspace_id);
  const tint = tintOf(workspace?.color);
  // A local page can have the whole window (tab full screen, or a video's own): the region then covers the app, which stays mounted under it.
  const fullscreen = useFullscreen(id, tab !== null && tab.where === "local" && tab.state !== "unsupported");
  const taken = shown !== null && shown.where === "local" && takesWindow(fullscreen, shown.id);
  return (
    <AnimatePresence>
      {tab === null || tree === null || shown === null || held === null ? null : (
        <motion.div key="page" {...PAGE} initial={shown.where === "local" ? false : PAGE.initial} data-region="page" className="web-region" data-fullscreen={taken ? "" : undefined} data-agent={agent ? "" : undefined} style={tint === null || agent ? undefined : ({ "--web-tint": tint } as React.CSSProperties)} role="region" aria-label={`Browser: ${tabName(shown)}`}>
          {shown.where === "unsupported" || shown.state === "unsupported" ? <UnsupportedTab /> : shown.where === "local" ? <LocalViewer tab={shown} tree={held} /> : <Viewer tab={shown} tree={held} />}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** A tab in a state or place this version of Dadi does not know: it cannot be shown, and the way forward is the update. */
function UnsupportedTab() {
  const { check } = useDesktopUpdate("viewer");
  return (
    <div role="alert" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <span className="text-[15px] font-semibold text-ink">This tab is not supported by this version of Dadi</span>
      <span className="text-[13px] text-ink-muted">This version of Dadi is out of date.</span>
      <Button tone="sage" size="md" pill onClick={check}>
        Update
      </Button>
    </div>
  );
}
