import { useNavigate } from "react-router-dom";
import { Icon } from "../../../shared/ui/Icon";
import { TabMark } from "../sidebar/rows";
import { tabName, visualTabs } from "../tree";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

/** Most shelf tiles and recent rows the page shows; the sidebar holds the rest. */
const SHELF_MAX = 12;
const RECENT_MAX = 5;

/** The address a tab goes to when picked from the page: a pinned tab's bookmark, else the page it is on. */
export function addressOf(tab: NasWebTab): string {
  return tab.pinned && tab.pinned_url !== undefined && tab.pinned_url !== "" ? tab.pinned_url : tab.url;
}

/** What the page offers for `tab`'s workspace: its pinned tabs (the shelf) and the temporary tabs last used there, newest first, never the blank tab itself or another blank one. */
export function offersFor(tree: NasWebTree, tab: NasWebTab): { shelf: NasWebTab[]; recent: NasWebTab[] } {
  const ordered = visualTabs(tree, tab.workspace_id);
  const pinned = ordered.filter((other) => other.pinned);
  const temporary = ordered.filter((other) => !other.pinned);
  const usable = (other: NasWebTab) => other.id !== tab.id && addressOf(other) !== "" && addressOf(other) !== "about:blank";
  return {
    shelf: pinned.filter(usable).slice(0, SHELF_MAX),
    recent: temporary
      .filter(usable)
      .sort((a, b) => b.last_used_at.localeCompare(a.last_used_at))
      .slice(0, RECENT_MAX),
  };
}

/**
 * The page a new tab lands on, drawn by the app itself in the page's slot: no site is loaded, nothing is fetched, and the tab stays a pointer until an address is typed or one of
 * these is chosen (`onOpen` then opens it in this same tab). It offers the workspace's pinned tabs and the tabs it used last, and a way to the app's own pages.
 */
export function BlankTab({ tree, tab, onOpen }: { tree: NasWebTree; tab: NasWebTab; onOpen: (address: string) => void }) {
  const navigate = useNavigate();
  const { shelf, recent } = offersFor(tree, tab);
  return (
    <div className="absolute inset-0 overflow-auto" data-blank-tab="">
      <div className="mx-auto flex w-full max-w-[520px] flex-col gap-7 px-6 pt-[12vh] pb-10">
        <div className="flex flex-col gap-1">
          <h1 className="text-[20px] leading-7 font-semibold text-ink">A blank page</h1>
          <p className="text-[13.5px] text-ink-muted">Type an address or a search above.</p>
        </div>
        <section aria-label="Pinned" className="flex flex-col gap-2">
          <h2 className="text-[12.5px] font-semibold text-ink-muted">Pinned</h2>
          {shelf.length === 0 ? (
            <p className="text-[13px] text-ink-faint">Pin a tab and it waits here, one click from any new tab.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2" role="list">
              {shelf.map((pinned) => (
                <button key={pinned.id} type="button" role="listitem" data-nav="" title={`${tabName(pinned)}\n${addressOf(pinned)}`} onClick={() => onOpen(addressOf(pinned))} className="ui-trans ui-hover-fill flex min-w-0 items-center gap-2 rounded-[12px] px-2.5 py-2 text-left outline-none">
                  <TabMark tab={pinned} />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{tabName(pinned)}</span>
                </button>
              ))}
            </div>
          )}
        </section>
        {recent.length === 0 ? null : (
          <section aria-label="Recent" className="flex flex-col gap-1">
            <h2 className="text-[12.5px] font-semibold text-ink-muted">Recent</h2>
            {recent.map((other) => (
              <button key={other.id} type="button" data-nav="" title={addressOf(other)} onClick={() => onOpen(addressOf(other))} className="ui-trans ui-hover-fill flex min-w-0 items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-left outline-none">
                <TabMark tab={other} />
                <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">{tabName(other)}</span>
              </button>
            ))}
          </section>
        )}
        <nav aria-label="Dadi" className="flex gap-1">
          {(
            [
              ["Agents", "/hath"],
              ["Planner", "/planner"],
            ] as const
          ).map(([label, path]) => (
            <button key={path} type="button" data-nav="" onClick={() => navigate(path)} className="ui-trans ui-hover-fill flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[12.5px] text-ink-muted outline-none">
              <Icon name="chevron" size={13} />
              {label}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
