import { GIT_KEY } from "../file/git/useGit";
import { localEngineAvailable, syncChanged } from "../../../shared/desktop/browser";
import { logLine } from "../../../shared/lib/log";
import type { QueryClient } from "@tanstack/react-query";
import { reduceTabEvent } from "./tabEvents";
import { reduceFileEvent } from "../file/events";
import { reduceLanguageEvent } from "../file/languages";
import { folderMirror } from "./useFolders";

/**
 * Take one of Nas's events (the sync link's `event` frames) if it is a browsing one: sign-ins another device pushed, a repository, a folder listing, a tab, a file or a language server. Returns whether
 * it was, so the caller does not also refetch what the event never changed. The tree itself arrives as the link's commits (`linkFeed.ts`).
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
  if (reduceTabEvent(queryClient, event) || reduceFileEvent(queryClient, event) || reduceLanguageEvent(queryClient, event)) {
    return true;
  }
  return false;
}
