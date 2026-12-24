import type { QueryClient } from "@tanstack/react-query";
import { parentPath } from "../../../shared/lib/content/fileLink";
import type { NasFsChanged } from "../../../types/nas";

/** The last `fs_changed` event of a path, for who changed it; set by {@link reduceFileEvent}. */
export const fsChangeKey = (path: string) => ["nas", "files", "change", path] as const;

/** Whether `event` is a path change. */
export function isFsChanged(event: unknown): event is NasFsChanged {
  return typeof event === "object" && event !== null && (event as { type?: unknown }).type === "fs_changed" && typeof (event as { path?: unknown }).path === "string";
}

/**
 * Takes an `fs_changed` event: remembers who changed the path and reads the path's stat and its folder's listing again, which is how an open file or folder learns of it.
 * Events are not replayed, so the stream reopening reads everything under `["nas","files"]` again as well. Returns whether the event was one.
 */
export function reduceFileEvent(queryClient: QueryClient, event: unknown): boolean {
  if (!isFsChanged(event)) {
    return false;
  }
  queryClient.setQueryData(fsChangeKey(event.path), event);
  void queryClient.invalidateQueries({ queryKey: ["nas", "files", "stat", event.path] });
  void queryClient.invalidateQueries({ queryKey: ["nas", "files", "list", parentPath(event.path)] });
  void queryClient.invalidateQueries({ queryKey: ["nas", "files", "list", event.path] });
  return true;
}
