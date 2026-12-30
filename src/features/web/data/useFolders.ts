import { useSyncExternalStore } from "react";
import { nas } from "../../../shared/api";
import { FolderMirror, type FolderSnapshot } from "./folders";

/** The one copy of the box's folders this device keeps (see {@link FolderMirror}): read when the box's event stream opens, and changed by its `fs_folders` events. */
export const folderMirror = new FolderMirror({
  folders: (since) => nas.folders(since),
  // Read at each use: a test or a view without storage holds nothing between launches.
  storage: { getItem: (key) => (typeof localStorage === "undefined" ? null : localStorage.getItem(key)), setItem: (key, value) => (typeof localStorage === "undefined" ? undefined : localStorage.setItem(key, value)) },
  later: (run, ms) => setTimeout(run, ms),
});

/** The folders and remembered files this device holds, live. */
export function useFolders(): FolderSnapshot {
  return useSyncExternalStore(folderMirror.subscribe, folderMirror.snapshot);
}
