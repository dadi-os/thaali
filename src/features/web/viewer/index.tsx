import { useEffect, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useLocation } from "react-router-dom";
import { getOpenTab, setOpenTab, subscribeOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { useRetained } from "../../../shared/hooks/useRetained";
import { FADE } from "../../../shared/motion";
import { useWebTree } from "../data/useWebTree";
import { isSystemOwned, tabName } from "../tree";
import { tintOf } from "../workspaceLook";
import { LocalViewer } from "../local/LocalViewer";
import { useLocalEngine } from "../local/useLocalEngine";
import { Viewer } from "./Viewer";

/**
 * The open tab, Ankur's or an agent's, as a region of the main area beside the sidebar and over whatever page the app is on, which stays where it was; the conversation rail and the sidebar stay usable.
 * It carries the tint of the tab's workspace (an agent's tab the gray of the Agents area), and goes when the route changes or the tab is closed, expires or is removed (and says so). Opening a tab of
 * another workspace (a favorite) leaves the sidebar on the workspace it shows.
 */
export function PageRegion() {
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
  return (
    <AnimatePresence>
      {tab === null || tree === null || shown === null || held === null ? null : (
        <motion.div key="page" {...FADE} className="web-region" data-agent={agent ? "" : undefined} style={tint === null || agent ? undefined : ({ "--web-tint": tint } as React.CSSProperties)} role="region" aria-label={`Browser: ${tabName(shown)}`}>
          {shown.where === "local" ? <LocalViewer tab={shown} tree={held} /> : <Viewer tab={shown} tree={held} />}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
