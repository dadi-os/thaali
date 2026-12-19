/** What an Arc sidebar export holds that Dadi can take: one entry per space, its pinned pages in sidebar order, and how many Arc favorites (top apps) it leaves behind: Dadi has no favorites. */
export type ArcSpace = { name: string; pinned: ArcPage[]; /** Pages in the space's "today" list, which Arc itself discards; they are counted and left behind. */ unpinned: number };
export type ArcPage = { url: string; title: string };
export type ArcImport = { spaces: ArcSpace[]; skippedFavorites: number };

type Item = { id: string; title?: string | null; parentID?: string | null; childrenIds?: string[]; data?: { tab?: { savedURL?: string; savedTitle?: string } } };

const isItem = (value: unknown): value is Item => typeof value === "object" && value !== null && "id" in value;
const isWeb = (url: string) => /^https?:\/\//i.test(url);

/**
 * Reads an Arc `StorableSidebar.json` and returns what would be imported. The file is only read: the folder tree of a space is flattened in its sidebar order, folders themselves
 * are not carried (Dadi has none), and a page whose address is not http(s) is left out. Anything that does not look like an Arc export throws.
 */
export function parseArc(json: unknown): ArcImport {
  const containers = (json as { sidebar?: { containers?: unknown[] } } | null)?.sidebar?.containers;
  const main = containers?.find((c): c is { spaces: unknown[]; items: unknown[]; topAppsContainerIDs?: unknown[] } => typeof c === "object" && c !== null && "spaces" in c && "items" in c);
  if (main === undefined) {
    throw new Error("This is not an Arc sidebar file (StorableSidebar.json).");
  }
  const items = new Map<string, Item>(main.items.filter(isItem).map((item) => [item.id, item]));
  const pagesUnder = (root: string): ArcPage[] => {
    const out: ArcPage[] = [];
    const seen = new Set<string>();
    const walk = (id: string) => {
      const item = items.get(id);
      if (item === undefined || seen.has(id)) {
        return;
      }
      seen.add(id);
      const tab = item.data?.tab;
      if (tab?.savedURL !== undefined && isWeb(tab.savedURL)) {
        out.push({ url: tab.savedURL, title: item.title ?? tab.savedTitle ?? "" });
      }
      item.childrenIds?.forEach(walk);
    };
    items.get(root)?.childrenIds?.forEach(walk);
    return out;
  };
  const spaces: ArcSpace[] = main.spaces.flatMap((space) => {
    if (typeof space !== "object" || space === null) {
      return [];
    }
    const { title, containerIDs } = space as { title?: string; containerIDs?: unknown[] };
    const containerOf = (kind: string): string | undefined => {
      const at = containerIDs?.indexOf(kind) ?? -1;
      const id = at < 0 ? undefined : containerIDs?.[at + 1];
      return typeof id === "string" ? id : undefined;
    };
    const pinnedRoot = containerOf("pinned");
    const unpinnedRoot = containerOf("unpinned");
    return [{ name: title ?? "Untitled", pinned: pinnedRoot === undefined ? [] : pagesUnder(pinnedRoot), unpinned: unpinnedRoot === undefined ? 0 : pagesUnder(unpinnedRoot).length }];
  });
  const skippedFavorites = (main.topAppsContainerIDs ?? []).filter((id): id is string => typeof id === "string").flatMap((id) => pagesUnder(id)).length;
  return { spaces, skippedFavorites };
}

/** A one-line account of what an import would create, for the dialog before anything is made. */
export function summary(parsed: ArcImport): string {
  const pinned = parsed.spaces.reduce((n, s) => n + s.pinned.length, 0);
  const left = parsed.spaces.reduce((n, s) => n + s.unpinned, 0);
  return `${parsed.spaces.length} workspaces, ${pinned} pinned pages, ${left} open pages in "today" lists and ${parsed.skippedFavorites} Arc favorites are skipped.`;
}
