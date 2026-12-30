import { GIT_KEY } from "../file/git/useGit";
import { localEngineAvailable, syncChanged } from "../../../shared/desktop/browser";
import { flash } from "../../../shared/diagnostics/flash";
import { logLine } from "../../../shared/lib/log";
import type { QueryClient } from "@tanstack/react-query";
import type { NasWebTree } from "../../../types/nas";
import { WEB_TREE_KEY } from "./keys";
import { applyPatchEvent, applyWebEvent, isWebEvent, type CommitProgress, type NasWebPatch } from "./reducer";
import { reduceTabEvent } from "./tabEvents";
import { reduceFileEvent } from "../file/events";
import { folderMirror } from "./useFolders";

/** What the patch events of the commit being applied still owe, per cache. */
const progress = new WeakMap<QueryClient, CommitProgress>();

/**
 * Take a Nas event if it is a browsing one: patch the cached tree in place, or read it again when the event says the tree moved on without
 * this client. Returns whether the event was a browsing one, so the caller does not also refetch what it never changed.
 */
export function reduceWebEvent(queryClient: QueryClient, event: unknown): boolean {
  if (typeof event === "object" && event !== null && (event as { type?: unknown }).type === "workspace_sync_changed") {
    // Another device pushed this workspace's sign-ins; take them into the profile running here.
    const { id, version } = event as { id: string; version: number };
    if (localEngineAvailable()) {
      void syncChanged(id, version).catch((error) => logLine("warn", `web sync ${id}: ${String(error)}`));
    }
    return true;
  }
  if (typeof event === "object" && event !== null && (event as { type?: unknown }).type === "git_changed") {
    void queryClient.invalidateQueries({ queryKey: GIT_KEY });
    return true;
  }
  if (folderMirror.take(event)) {
    return true;
  }
  if (reduceTabEvent(queryClient, event) || reduceFileEvent(queryClient, event)) {
    return true;
  }
  if (!isWebEvent(event)) {
    return false;
  }
  const held = queryClient.getQueryData<NasWebTree>(WEB_TREE_KEY);
  if (held === undefined) {
    return true;
  }
  const patched = "part" in event ? applyPatchEvent(held, event as NasWebPatch, progress.get(queryClient) ?? null) : null;
  if (patched !== null) {
    progress.set(queryClient, patched.progress);
  }
  const { tree, refetch } = patched ?? applyWebEvent(held, event as Parameters<typeof applyWebEvent>[1]);
  if (tree !== held) {
    flash("tree_patch", event.type === "tab_state" ? `${(event as { tab: string }).tab} ${Object.keys(event).filter((field) => !["type", "tab", "rev"].includes(field)).join(",")}` : event.type);
    queryClient.setQueryData(WEB_TREE_KEY, tree);
  } else {
    flash("event_noop", event.type);
  }
  if (refetch) {
    flash("tree_refetch", event.type);
    void queryClient.refetchQueries({ queryKey: WEB_TREE_KEY }, { cancelRefetch: false });
  }
  return true;
}
