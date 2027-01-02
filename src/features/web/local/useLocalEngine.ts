import { useEffect, useRef } from "react";
import { setOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { note } from "../../../contexts/note";
import { placeAfterOpener } from "../paging";
import { createPopupGate } from "./popupGate";
import { webOutbox } from "../data/webOutbox";
import { logLine } from "../../../shared/lib/log";
import type { NasWebLocalPatch } from "../../../types/nas";
import { browserEngine, type BrowserEvent, localEngineAvailable, onOpenedLinks, setPageAppearance, setPinnedTabs, setWarmLimit, takeOpenedLinks } from "../../../shared/desktop/browser";
import { FAST_S } from "../../../shared/motion";
import { SELECTED_KEY, selectedWorkspace } from "../sidebar/state";
import type { NasWebTree } from "../../../types/nas";
import { workspacesOf } from "../tree";
import { failureWords, useWebActions } from "../data/useWebActions";
import { useWebTree } from "../data/useWebTree";
import { replayPageKey } from "./pageKeys";
import { syncProblem, syncRecovered } from "./syncHealth";
import { sendFullscreen } from "./fullscreen";
import { systemRefusal } from "./bars";
import { pendingReports, applyBrowserEvent, litPage, markLit, setWarm } from "./store";

const REPORT_MS = 1500;

function report(event: Extract<BrowserEvent, { kind: "state" }>): void {
  const change: NasWebLocalPatch = {};
  // A page gone to starts at its top: the scroll kept with the address it left is not its own.
  if (event.url != null) {
    change.url = event.url;
    change.scroll = { x: 0, y: 0 };
  }
  if (event.title != null) change.title = event.title;
  if (event.can_back != null) change.can_back = event.can_back;
  if (event.can_forward != null) change.can_forward = event.can_forward;
  if (event.loading != null) change.loading = event.loading;
  if (Object.keys(change).length === 0) {
    return;
  }
  const held = pendingReports.get(event.tab);
  if (held !== undefined) {
    clearTimeout(held.timer);
  }
  const merged = { ...held?.change, ...change };
  const timer = setTimeout(() => {
    pendingReports.delete(event.tab);
    // Through the retry queue, so a report never reaches the box ahead of the tab's create.
    webOutbox.enqueue({ kind: "local", id: event.tab, body: merged }, "update the tab", undefined, (error) => {
      logLine("warn", `web local report ${event.tab}: ${failureWords(error)}`);
      return true;
    });
  }, REPORT_MS);
  pendingReports.set(event.tab, { change: merged, timer });
}

/** The workspaces whose browser this device warms: Ankur's own. An agent's workspace is system-owned and Nas refuses every sync call about it. */
export function workspacesToWarm(tree: NasWebTree | undefined): string[] {
  return tree === undefined ? [] : workspacesOf(tree).map((workspace) => workspace.id);
}

/**
 * Listens to the local engine for as long as the page region is mounted: folds page state into the lit tabs (a page the engine put to sleep becomes a pointer
 * again, without a word), adopts a popup (window.open, target=_blank) as a new tab beside the one that opened it, and keeps the engine told of the app's theme
 * (pages see it as `prefers-color-scheme`), of reduced motion, and of which tabs are pinned.
 */
export function useLocalEngine(): void {
  const popupGate = useRef(createPopupGate());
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
    // How many pages the engine keeps lit is its own to decide from the machine's memory, unless this device says a number (`thaali.warmViews`).
    const kept = Number(localStorage.getItem("thaali.warmViews"));
    if (kept > 0) {
      void setWarmLimit(kept).catch(() => undefined);
    }
    // After the window reloaded, pages that were lit are still running in the engine; take them back into the store.
    void browserEngine()
      .lit()
      .then(
        (running) => running.forEach((page) => litPage(page.tab) === undefined && markLit(page.tab, page.url)),
        (error) => logLine("warn", `local engine lit pages: ${failureWords(error)}`),
      );
    void browserEngine()
      .subscribe((event) => {
        applyBrowserEvent(event);
        if (event.kind === "key") {
          replayPageKey(event.key);
        }
        if (event.kind === "page_fullscreen") {
          sendFullscreen({ type: "page", tab: event.tab, on: event.on });
        }
        if (event.kind === "permission_refused") {
          pushToast({ key: `web-system-${event.permission}`, tone: "error", ...systemRefusal(event.permission) });
        }
        if (event.kind === "sync_problem") {
          syncProblem(event.workspace, event.code);
        }
        if (event.kind === "sync_recovered") {
          syncRecovered(event.workspace);
        }
        if (event.kind === "state" && litPage(event.tab) !== undefined) {
          report(event);
        }
        if (event.kind === "popup") {
          // The tab opens beside the one that asked; when the tree does not hold that tab yet, it still opens, in the workspace on show.
          const current = held.current;
          const opener = current?.tabs.find((tab) => tab.id === event.opener);
          const workspace = opener?.workspace_id ?? (current === undefined ? null : selectedWorkspace(current, localStorage.getItem(SELECTED_KEY)));
          if (workspace === null) {
            logLine("warn", `popup_dropped opener=${event.opener} url=${event.url} reason=no_workspace`, "popup_dropped");
          } else if (!popupGate.current(event.opener, event.url, Date.now())) {
            logLine("info", `popup_dropped opener=${event.opener} url=${event.url} reason=repeat`, "popup_dropped");
          } else {
            actions
              .createTab(workspace, event.url, opener === undefined ? undefined : placeAfterOpener(opener))
              .then((created) => {
                logLine("info", `tab_created_for_popup opener=${event.opener} tab=${created.id} url=${event.url} background=${event.background}`, "tab_created_for_popup");
                // A window no press asked for opens behind, and says so quietly; one a person asked for is shown.
                if (event.background) {
                  note("Opened a new tab");
                } else {
                  setOpenTab(created.id);
                }
              })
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

  // Pages follow the app's theme, live: dark here is dark there. A page fades in over its picture unless motion is reduced.
  useEffect(() => {
    if (!localEngineAvailable()) {
      return undefined;
    }
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const tell = () => void setPageAppearance(dark.matches, calm.matches ? 0 : Math.round(FAST_S * 1000)).catch((error) => logLine("warn", `page appearance: ${failureWords(error)}`));
    tell();
    dark.addEventListener("change", tell);
    calm.addEventListener("change", tell);
    return () => {
      dark.removeEventListener("change", tell);
      calm.removeEventListener("change", tell);
    };
  }, []);

  // Pinned tabs are the last the engine puts to sleep.
  const pinnedKey = (tree?.tabs ?? []).filter((tab) => tab.where === "local" && tab.pinned).map((tab) => tab.id).join(",");
  useEffect(() => {
    if (localEngineAvailable() && tree !== undefined) {
      void setPinnedTabs(pinnedKey === "" ? [] : pinnedKey.split(",")).catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinnedKey, tree === undefined]);

  // Every workspace on screen is warmed by the engine in the background, so its first tab opens at once.
  const workspaceKey = workspacesToWarm(tree).join(",");
  useEffect(() => {
    if (!localEngineAvailable() || workspaceKey === "") {
      return;
    }
    browserEngine()
      .warm(workspaceKey.split(","))
      .then(setWarm, (error) => logLine("warn", `local engine warm: ${failureWords(error)}`));
  }, [workspaceKey]);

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
