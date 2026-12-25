import { useEffect, useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { nas } from "../../../../shared/api";
import { Tree, type TreeRowData } from "../../../../shared/components/Tree";
import { BOX_HOME, ancestorsOf } from "../../../../shared/lib/content/fileLink";
import { Icon } from "../../../../shared/ui/Icon";
import { listKey } from "./useFolder";

/** How long a folder's listing is reused by the tree before it asks Nas again, in ms. */
const FRESH_MS = 5_000;

/** Props of {@link FolderTree}. */
export type FolderTreeProps = {
  /** The folder the explorer shows; its row is marked and it and its ancestors are opened. */
  current: string;
  /** A folder's name was pressed (or Enter): show it in the list. */
  onOpenFolder: (path: string) => void;
  /** A folder's children could not be loaded. */
  onError: (err: unknown) => void;
  /** The accessible name of the tree. */
  label?: string;
};

/**
 * The folder tree: the home and the folders under it, loaded one level at a time as they open, drawn by the shared Tree (a
 * press shows the folder in the list and opens it, the chevron only opens and closes, the arrow keys walk it). A folder is
 * expandable until its listing says it holds no folders; the listing is the one the file list reads, so it costs nothing extra.
 */
export function FolderTree({ current, onOpenFolder, onError, label = "Folders" }: FolderTreeProps) {
  const [open, setOpen] = useState<string[]>([BOX_HOME]);

  useEffect(() => {
    setOpen((now) => [...new Set([...now, ...ancestorsOf(current), current])]);
  }, [current]);

  const results = useQueries({ queries: open.map((path) => ({ queryKey: listKey(path), queryFn: () => nas.listFiles(path), staleTime: FRESH_MS })) });
  const failure = results.find((result) => result.error !== null)?.error ?? null;
  useEffect(() => {
    if (failure !== null) {
      onError(failure);
    }
  }, [failure, onError]);

  const stamp = results.map((result) => `${result.status}${result.dataUpdatedAt}`).join();
  const rows = useMemo(() => {
    const listings = new Map(open.map((path, index) => [path, results[index]!]));
    const walk = (path: string, name: string, depth: number): TreeRowData[] => {
      const listing = listings.get(path);
      const folders = listing?.data?.entries.filter((entry) => entry.kind === "folder");
      const expandable = folders === undefined || folders.length > 0;
      const shown = expandable && listing !== undefined;
      return [
        { id: path, depth, label: name, icon: <Icon name={shown ? "folderOpen" : "folder"} size={14} />, expandable, open: shown, selected: path === current },
        ...(shown ? (folders === undefined ? (listing.error === null ? [{ id: `loading:${path}`, depth: depth + 1, kind: "loading" as const }] : []) : folders.flatMap((entry) => walk(entry.path, entry.name, depth + 1))) : []),
      ];
    };
    return walk(BOX_HOME, "Home", 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp, open.join(), current]);

  const toggle = (path: string, on: boolean) => setOpen((now) => (on ? [...new Set([...now, path])] : now.filter((p) => p !== path)));

  return (
    <Tree
      label={label}
      rows={rows}
      activeId={current}
      onToggle={(id, on) => (id === BOX_HOME && !on ? undefined : toggle(id, on))}
      onActivate={(id) => {
        toggle(id, true);
        onOpenFolder(id);
      }}
    />
  );
}
