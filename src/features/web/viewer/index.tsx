import { useEffect, useSyncExternalStore } from "react";
import { getOpenTab, setOpenTab, subscribeOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { useRetained } from "../../../shared/hooks/useRetained";
import { Modal, MODAL_HELPER } from "../../../shared/overlay/Modal";
import { useWebTree } from "../data/useWebTree";
import { tabName } from "../tree";
import { Viewer } from "./Viewer";

/**
 * The browser tab's modal host: it shows the tab `setOpenTab` named, centred over the window, with the page and all of its chrome. A tab that goes
 * from the tree while open (closed by a task, expired, moved to another workspace) closes the modal and says so. Esc and a press outside close it through the dismiss stack, and a prompt or menu over it closes first.
 */
export function TabModal() {
  const id = useSyncExternalStore(subscribeOpenTab, getOpenTab);
  const { query } = useWebTree();
  const tree = query.data ?? null;
  const tab = id === null || tree === null ? null : (tree.tabs.find((candidate) => candidate.id === id) ?? null);
  const shown = useRetained(tab);
  const held = useRetained(tree);
  useEffect(() => {
    if (id !== null && tree !== null && tab === null) {
      setOpenTab(null);
      pushToast({ key: "web-tab-gone", tone: "info", title: "That tab was closed" });
    }
  }, [id, tree, tab]);
  return (
    <Modal open={tab !== null} onClose={() => setOpenTab(null)} label={shown === null ? "Browser tab" : `Browser: ${tabName(shown)}`} panelClassName={MODAL_HELPER}>
      {shown === null || held === null ? null : <Viewer tab={shown} tree={held} />}
    </Modal>
  );
}
