import { useEffect, useRef } from "react";
import { setOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { nas } from "../../../shared/api";
import { logLine } from "../../../shared/lib/log";
import type { NasWebLocalPatch } from "../../../types/nas";
import { browserEngine, type BrowserEvent, localEngineAvailable, onOpenedLinks, takeOpenedLinks } from "../../../shared/desktop/browser";
import { SELECTED_KEY, selectedWorkspace } from "../sidebar/state";
import { failureWords, useWebActions } from "../data/useWebActions";
import { useWebTree } from "../data/useWebTree";
import { applyBrowserEvent } from "./store";

const REPORT_MS = 1500;

/** What each lit tab last said, folded until a quiet moment and then told to Nas, so the pointer shows where the page is on other devices. */
const pending = new Map<string, { change: NasWebLocalPatch; timer: ReturnType<typeof setTimeout> }>();

function report(event: Extract<BrowserEvent, { kind: "state" }>): void {
  const change: NasWebLocalPatch = {};
  if (event.url != null) change.url = event.url;
  if (event.title != null) change.title = event.title;
  if (event.can_back != null) change.can_back = event.can_back;
  if (event.can_forward != null) change.can_forward = event.can_forward;
  if (event.loading != null) change.loading = event.loading;
  if (Object.keys(change).length === 0) {
    return;
  }
  const held = pending.get(event.tab);
  if (held !== undefined) {
    clearTimeout(held.timer);
  }
  const merged = { ...held?.change, ...change };
  const timer = setTimeout(() => {
    pending.delete(event.tab);
    nas.web.patchLocal(event.tab, merged).catch((error) => logLine("warn", `web local report ${event.tab}: ${failureWords(error)}`));
  }, REPORT_MS);
  pending.set(event.tab, { change: merged, timer });
}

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
        if (event.kind === "state") {
          report(event);
        }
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
