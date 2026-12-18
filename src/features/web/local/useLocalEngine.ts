import { useEffect, useRef } from "react";
import { setOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { browserEngine, localEngineAvailable, onOpenedLinks, takeOpenedLinks } from "../../../shared/desktop/browser";
import { SELECTED_KEY, selectedWorkspace } from "../sidebar/state";
import { failureWords, useWebActions } from "../data/useWebActions";
import { useWebTree } from "../data/useWebTree";
import { applyBrowserEvent } from "./store";

/**
 * Listens to the local engine for as long as the page region is mounted: folds page state into the lit tabs, tells Ankur when a page was discarded, and adopts a popup
 * (window.open, target=_blank) as a new tab beside the one that opened it.
 */
export function useLocalEngine(): void {
  const actions = useWebActions();
  const { query } = useWebTree();
  const tree = query.data;
  const held = useRef(tree);
  held.current = tree;
  useEffect(() => {
    if (!localEngineAvailable()) {
      return undefined;
    }
    let off: (() => void) | undefined;
    let stopped = false;
    void browserEngine()
      .subscribe((event) => {
        applyBrowserEvent(event);
        if (event.kind === "discarded") {
          pushToast({ key: `web-discard-${event.tab}`, tone: "info", title: "A tab was paused to save memory", body: "Click it to bring it back" });
        } else if (event.kind === "popup") {
          const opener = held.current?.tabs.find((tab) => tab.id === event.opener);
          if (opener !== undefined) {
            actions
              .createTab(opener.workspace_id, event.url)
              .then((created) => setOpenTab(created.id))
              .catch((error) => pushToast({ key: "web-popup", tone: "error", title: "Couldn’t open the link", body: failureWords(error) }));
          }
        }
      })
      .then((unlisten) => (stopped ? unlisten() : (off = unlisten)));
    return () => {
      stopped = true;
      off?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree === undefined]);

  // Links other apps hand Dadi (it is the default browser) open as a new tab in the workspace he was last in.
  useEffect(() => {
    if (!localEngineAvailable() || tree === undefined) {
      return undefined;
    }
    let off: (() => void) | undefined;
    let stopped = false;
    const drain = async () => {
      const current = held.current;
      const workspace = current === undefined ? null : selectedWorkspace(current, localStorage.getItem(SELECTED_KEY));
      if (workspace === null) {
        return;
      }
      for (const url of await takeOpenedLinks()) {
        try {
          setOpenTab((await actions.createTab(workspace, url)).id);
        } catch (error) {
          pushToast({ key: "web-link", tone: "error", title: "Couldn’t open the link", body: failureWords(error) });
        }
      }
    };
    void drain();
    void onOpenedLinks(() => void drain()).then((unlisten) => (stopped ? unlisten() : (off = unlisten)));
    return () => {
      stopped = true;
      off?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree === undefined]);
}
