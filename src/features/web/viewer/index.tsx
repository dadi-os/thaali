import { useEffect, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useLocation } from "react-router-dom";
import { getOpenTab, setOpenTab, subscribeOpenTab, type WebTabPresentation } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { useRetained } from "../../../shared/hooks/useRetained";
import { FADE } from "../../../shared/motion";
import { Modal, MODAL_HELPER } from "../../../shared/overlay/Modal";
import { useWebTree } from "../data/useWebTree";
import { tintOf } from "../workspaceLook";
import { tabName } from "../tree";
import { Viewer } from "./Viewer";

/** The open tab as the tree holds it, when it is shown the way `presentation` says. A tab that goes from the tree while open (closed by a task, expired, moved to another workspace) closes and says so. */
function useOpenTab(presentation: WebTabPresentation) {
  const open = useSyncExternalStore(subscribeOpenTab, getOpenTab);
  const id = open?.presentation === presentation ? open.id : null;
  const { query } = useWebTree();
  const tree = query.data ?? null;
  const tab = id === null || tree === null ? null : (tree.tabs.find((candidate) => candidate.id === id) ?? null);
  useEffect(() => {
    if (id !== null && tree !== null && tab === null) {
      setOpenTab(null);
      pushToast({ key: "web-tab-gone", tone: "info", title: "That tab was closed" });
    }
  }, [id, tree, tab]);
  return { tab, tree, shown: useRetained(tab), held: useRetained(tree) };
}

/**
 * The browser tab's modal host: it shows a tab opened as a preview, centred over the window, with the page and all of its chrome. Esc and a press outside close it
 * through the dismiss stack, and a prompt or menu over it closes first.
 */
export function TabModal() {
  const { tab, shown, held } = useOpenTab("modal");
  return (
    <Modal open={tab !== null} onClose={() => setOpenTab(null)} label={shown === null ? "Browser tab" : `Browser: ${tabName(shown)}`} panelClassName={MODAL_HELPER}>
      {shown === null || held === null ? null : <Viewer tab={shown} tree={held} presentation="modal" />}
    </Modal>
  );
}

/**
 * The user's open tab as a region of the main area, beside the sidebar and over whatever page the app is on, which stays where it was. It carries the tint of the
 * tab's workspace, and goes when the route changes or the tab is closed. Opening a tab of another workspace (a favorite) leaves the sidebar on the workspace it shows.
 */
export function PageRegion() {
  const { tab, tree, shown, held } = useOpenTab("page");
  const { pathname } = useLocation();
  useEffect(() => {
    if (getOpenTab()?.presentation === "page") {
      setOpenTab(null);
    }
  }, [pathname]);
  const workspace = (shown === null ? undefined : held?.workspaces.find((candidate) => candidate.id === shown.workspace_id)) ?? null;
  const tint = tintOf(workspace?.color);
  return (
    <AnimatePresence>
      {tab === null || tree === null || shown === null || held === null ? null : (
        <motion.div key="page" {...FADE} className="web-region" style={tint === null ? undefined : ({ "--web-tint": tint } as React.CSSProperties)} role="region" aria-label={`Browser: ${tabName(shown)}`}>
          <Viewer tab={shown} tree={held} presentation="page" />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
