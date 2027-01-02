import type { QueryClient } from "@tanstack/react-query";
import { subscribeOpenTab } from "../../../contexts/webTab";
import { clearWarning, setWarning } from "../../../contexts/health";
import { decodeWebTree } from "../../../shared/api/decode";
import type { NasLink } from "../../../shared/api/nas/link";
import { flash } from "../../../shared/diagnostics/flash";
import { logLine } from "../../../shared/lib/log";
import type { NasWebTabPatch, NasWebTree } from "../../../types/nas";
import { places } from "../file/places";
import { subscribeLocal } from "../local/store";
import { reduceWebEvent } from "./events";
import { WEB_TREE_KEY } from "./keys";
import { loadedTabs } from "./loaded";
import { applyCommit, applyWebEvent } from "./reducer";
import { folderMirror } from "./useFolders";
import { webOutbox } from "./webOutbox";

/** Events that are nobody's in particular and land within this window read the task list once. */
const COALESCE_MS = 300;
/** The link has to have been down this long, with the mesh up, before a warning says so; a shorter drop is only logged. */
const WARN_AFTER_MS = 15_000;
const LIGHT = "live_stream:nas";
/** What is read again each time the link comes up: Nas's events since it went down were not kept for it. The tree is not among them, since the link brings it. */
const ON_OPEN: ReadonlyArray<readonly string[]> = [["nas", "tasks"], ["nas", "web", "prompts"], ["nas", "files"], ["nas", "git"]];

/**
 * Keeps this device's copy of Nas current from the sync link, and Nas's idea of this device: every snapshot, commit and tab state is applied to the browsing tree in place (the link's held tree and
 * the query cache), Nas's other events go where `reduceWebEvent` takes them or read the task list again, and the set of tabs loaded here is said whenever it changes. A commit or state the tree cannot
 * follow has the link fetch the tree whole. Returns the function that stops all of it. `meshUp` says whether a down link is worth a warning (with the mesh down, that is what is reported).
 */
export function followLink(link: NasLink, queryClient: QueryClient, meshUp: () => boolean): () => void {
  let coalesce: ReturnType<typeof setTimeout> | null = null;
  let warn: ReturnType<typeof setTimeout> | null = null;
  const report = () => link.setLoaded(loadedTabs(link.held.current));
  const put = (tree: NasWebTree) => {
    link.held.set(tree);
    queryClient.setQueryData(WEB_TREE_KEY, tree);
    report();
  };
  const stopLink = link.subscribe((message) => {
    switch (message.type) {
      case "open":
        if (warn !== null) {
          clearTimeout(warn);
          warn = null;
        }
        clearWarning(LIGHT);
        for (const queryKey of ON_OPEN) {
          void queryClient.invalidateQueries({ queryKey });
        }
        void folderMirror.sync();
        webOutbox.reachable(true);
        return;
      case "snapshot":
        try {
          put(decodeWebTree(message.tree));
          flash("tree_replaced", `rev ${message.rev}`);
        } catch (error) {
          logLine("error", `the box's browsing tree could not be read: ${String(error)}`, "nas_link_snapshot_unreadable");
        }
        return;
      case "commit": {
        const held = link.held.current;
        if (held === null) {
          return;
        }
        const next = applyCommit(held, message.rev, message.changes);
        if (next === null) {
          flash("tree_refetch", `commit ${message.rev} on ${held.rev}`);
          logLine("warn", `commit ${message.rev} does not follow the tree held at ${held.rev}; fetching it whole`, "nas_link_gap");
          link.resync();
        } else if (next !== held) {
          flash("tree_patch", `commit ${message.rev}`);
          put(next);
        }
        return;
      }
      case "state": {
        const held = link.held.current;
        const state = message.state as NasWebTabPatch;
        if (held === null) {
          return;
        }
        const { tree, refetch } = applyWebEvent(held, state);
        if (tree !== held) {
          flash("tree_patch", state.tab);
          put(tree);
        } else if (refetch && state.rev > held.rev) {
          flash("tree_refetch", `state ${state.rev} on ${held.rev}`);
          logLine("warn", `a tab state at ${state.rev} is ahead of the tree held at ${held.rev}; fetching it whole`, "nas_link_gap");
          link.resync();
        }
        return;
      }
      case "event":
        if (!reduceWebEvent(queryClient, message.event) && coalesce === null) {
          coalesce = setTimeout(() => {
            coalesce = null;
            void queryClient.invalidateQueries({ queryKey: ["nas", "tasks"] });
          }, COALESCE_MS);
        }
        return;
      case "down":
        webOutbox.reachable(false);
        if (warn === null) {
          warn = setTimeout(() => {
            warn = null;
            if (!link.connected && meshUp()) {
              setWarning({ key: LIGHT, tone: "error", module: "system", label: "Nas not live", detail: "The link to the box keeps dropping; reconnecting.", target: { kind: "logs", service: "nas", q: "", at: new Date().toISOString() } });
            }
          }, WARN_AFTER_MS);
        }
        return;
      case "unsupported":
        void queryClient.invalidateQueries({ queryKey: WEB_TREE_KEY });
        return;
    }
  });
  const stops = [stopLink, subscribeLocal(report), places.subscribe(report), subscribeOpenTab(report)];
  report();
  return () => {
    stops.forEach((stop) => stop());
    clearWarning(LIGHT);
    if (coalesce !== null) {
      clearTimeout(coalesce);
    }
    if (warn !== null) {
      clearTimeout(warn);
    }
  };
}
