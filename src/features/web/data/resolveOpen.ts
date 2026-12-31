import type { NasWebTab, NasWebTree } from "../../../types/nas";

/** Query parameters that only say where a visitor came from: two addresses that differ by them are the same page. */
const TRACKING = /^(utm_[a-z_]+|fbclid|gclid|dclid|msclkid|mc_[a-z]+|igshid|yclid|_ga|_gl)$/i;

/** An address with its fragment and tracking parameters taken off, so that "the same page" can be asked of two spellings; an address that cannot be read is compared as it is. */
export function pageAddress(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    for (const key of [...parsed.searchParams.keys()]) {
      if (TRACKING.test(key)) {
        parsed.searchParams.delete(key);
      }
    }
    return parsed.href;
  } catch {
    return url;
  }
}

/** The tab already open on `url` in a workspace, or null: the open-or-switch rule opens a page by switching to it, and makes a tab only when none shows it. Pages of the same site are never treated as the same page. */
export function findOpenTab(tree: NasWebTree, workspaceId: string, url: string): NasWebTab | null {
  const wanted = pageAddress(url);
  return tree.tabs.find((tab) => tab.workspace_id === workspaceId && tab.url !== "" && pageAddress(tab.url) === wanted) ?? null;
}
