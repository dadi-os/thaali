import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { pushToast } from "../../../contexts/toasts";
import { chaavi, nas } from "../../../shared/api";
import { CHAAVI_ITEMS_KEY } from "../../../shared/api/chaavi";
import { fillableTypes, fillLocal } from "../../../shared/desktop/browser";
import { confirmOwner } from "../../../shared/desktop/owner";
import { logLine } from "../../../shared/lib/log";
import type { ChaaviItem, ChaaviItemType } from "../../../types/chaavi";
import type { NasWebTree } from "../../../types/nas";
import { WEB_TREE_KEY } from "../data/keys";
import { failureWords } from "../data/useWebActions";
import { fillEntries, nothingToFill, siteIcons, type FillEntry, type FillState } from "./fill";
import { fillable } from "./logins";
import { noteFilled } from "./store";

/** How long a catalog read ahead of the list counts as fresh, in ms; a change Chaavi announces makes it stale at once. */
const AHEAD_MS = 5 * 60_000;
/** How long the list waits to hear which fields the page has before it opens without knowing, in ms. */
const PAGE_WAIT_MS = 250;

/** The fill list of one local tab, as its viewer holds it. */
export type Fill = {
  /** What the list shows, or null while it is away. */
  state: FillState | null;
  /** Opens the list for the page the tab is on. */
  raise: () => void;
  /** Fills the page with the item chosen; a fill that fails, or finds nothing to write into, is a toast. */
  fill: (item: string) => void;
  /** Asks this computer's owner, then reads the list again. */
  unlock: () => void;
  dismiss: () => void;
};

/**
 * The fill list for the local tab `tab`, on the page at `url`. The vault's catalog is read ahead when the tab is shown, so the list opens from what the
 * app already holds and is searched in place: with the box far away it is still there at once. Opening it reads the catalog once more behind the list,
 * never while typing. Choosing an item puts the list away at once and fills as soon as Chaavi answers.
 */
export function useFill(tab: string, url: string): Fill {
  const queryClient = useQueryClient();
  const [state, setState] = useState<FillState | null>(null);
  const page = useRef(url);
  page.current = url;
  /** Counts openings, so an answer for a list that has gone (or was opened again) is dropped. */
  const turn = useRef(0);
  /** What the list last showed, and the site it was shown for. */
  const shown = useRef<{ host: string; entries: FillEntry[] }>({ host: "", entries: [] });
  const catalog = (staleTime: number) => queryClient.fetchQuery({ queryKey: CHAAVI_ITEMS_KEY, queryFn: () => chaavi.listItems(), staleTime });

  useEffect(() => {
    // Read ahead, so the first opening has the list; whether Chaavi can be reached is told when the list is opened.
    void catalog(AHEAD_MS).catch(() => undefined);
    return () => {
      turn.current += 1;
      setState(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const raise = () => {
    const at = page.current;
    const mine = ++turn.current;
    let address: URL | null;
    try {
      address = new URL(at);
    } catch {
      address = null;
    }
    if (address === null || !fillable(address)) {
      setState({ kind: "insecure" });
      return;
    }
    shown.current = { host: address.hostname, entries: [] };
    const show = (items: ChaaviItem[], types: ChaaviItemType[]) => {
      if (turn.current !== mine) {
        return;
      }
      // Site icons come from the tabs already held (Nas serves them); the address is made here because the list's own view has no way to the box.
      const entries = fillEntries(items, at, siteIcons(queryClient.getQueryData<NasWebTree>(WEB_TREE_KEY)?.tabs ?? [], (favicon) => nas.web.faviconUrl(favicon)));
      shown.current = { host: shown.current.host, entries };
      setState((held) => (held?.kind === "list" && JSON.stringify([held.entries, held.page]) === JSON.stringify([entries, types]) ? held : { kind: "list", entries, page: types }));
    };
    // Which fields the page has only orders the list, so a page that does not answer does not hold it up.
    const types = Promise.race([
      fillableTypes(tab).catch((error) => {
        logLine("warn", `fill: the page's fields were not read: ${failureWords(error)}`);
        return [] as ChaaviItemType[];
      }),
      new Promise<ChaaviItemType[]>((resolve) => setTimeout(() => resolve([]), PAGE_WAIT_MS)),
    ]);
    const held = queryClient.getQueryData<{ items: ChaaviItem[] }>(CHAAVI_ITEMS_KEY);
    if (held === undefined) {
      setState({ kind: "loading" });
    } else {
      void types.then((found) => show(held.items, found));
    }
    void Promise.all([catalog(0), types]).then(
      ([fresh, found]) => show(fresh.items, found),
      (error) => {
        if (turn.current === mine) {
          setState({ kind: /locked/i.test(failureWords(error)) ? "locked" : "unreachable" });
        }
      },
    );
  };

  const dismiss = () => {
    turn.current += 1;
    setState(null);
  };

  const fill = (item: string) => {
    const entry = shown.current.entries.find((candidate) => candidate.id === item);
    const name = entry?.name ?? "that";
    fillLocal(tab, item, shown.current.host).then(
      (result) => {
        if (result.filled.length === 0) {
          pushToast({ key: "web-fill", tone: "error", title: `Nothing to fill with ${name}`, body: entry === undefined ? undefined : nothingToFill(entry.type) });
          return;
        }
        if (result.filled.includes("password")) {
          noteFilled(tab, item);
        }
        // Chaavi recorded the use: the list's order and each row's last use follow it.
        void queryClient.invalidateQueries({ queryKey: CHAAVI_ITEMS_KEY });
      },
      (error) => pushToast({ key: "web-fill", tone: "error", title: `Couldn’t fill with ${name}`, body: failureWords(error) }),
    );
  };

  const unlock = () => void confirmOwner("unlock Chaavi to fill this page").then(raise, (error) => pushToast({ key: "web-fill", tone: "error", title: "Couldn’t unlock Chaavi", body: failureWords(error) }));

  return { state, raise, fill, unlock, dismiss };
}
