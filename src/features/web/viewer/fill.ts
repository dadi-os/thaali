import type { NasWebFieldFocus, NasWebFillItem, NasWebFillOffer } from "../../../types/nas";

/** Where the fill popover gets its offers and sends its choices. Nas answers it once its autofill routes exist; until then only the dev fixtures install one, and no source means no popover. */
export interface FillSource {
  /** The items Chaavi offers for the focused field: ids and non-secret facts only. */
  offer(focus: NasWebFieldFocus): Promise<NasWebFillOffer>;
  /** Fills the field with the item; the value goes from Chaavi to the page and never through here. `confirmOrigin` is set to fill an item that is for another site. */
  fill(offer: string, item: NasWebFillItem, confirmOrigin?: string): Promise<void>;
}

let source: FillSource | null = null;

/** Installs the fill source; called once at start by whatever stands behind it. */
export function installFillSource(next: FillSource): void {
  source = next;
}

/** The installed source, or null while nothing offers fills. */
export function installedFillSource(): FillSource | null {
  return source;
}

/** Splits an offer's items into those for this site (a card is offered anywhere) and those for another, each most recently used first. */
export function groupItems(items: readonly NasWebFillItem[]): { here: NasWebFillItem[]; other: NasWebFillItem[] } {
  const latest = (item: NasWebFillItem) => (item.last_used === undefined ? 0 : Date.parse(item.last_used.at));
  const byUse = (a: NasWebFillItem, b: NasWebFillItem) => latest(b) - latest(a) || a.name.localeCompare(b.name);
  const forThisSite = (item: NasWebFillItem) => item.match !== "other" || item.type === "card";
  return { here: items.filter(forThisSite).sort(byUse), other: items.filter((item) => !forThisSite(item)).sort(byUse) };
}

/** What a focused field does with its offer: fills the one exact login by itself, asks among several, offers cards at once, or says nothing. */
export type FillPlan = { kind: "auto"; item: NasWebFillItem } | { kind: "choose" } | { kind: "none" };

/** Decides {@link FillPlan}: a login form with exactly one exact-domain login is filled without asking (and never submitted); several matches, or a payment field with cards, show the chooser; nothing to offer shows nothing. */
export function planFill(kind: NasWebFieldFocus["kind"], items: readonly NasWebFillItem[]): FillPlan {
  if (kind === "payment") {
    return items.some((item) => item.type === "card") ? { kind: "choose" } : { kind: "none" };
  }
  const logins = items.filter((item) => item.type === "login" && item.match === "exact");
  if (kind === "login" && logins.length === 1 && items.filter((item) => item.type === "login").length === 1) {
    return { kind: "auto", item: logins[0]! };
  }
  return items.length === 0 ? { kind: "none" } : { kind: "choose" };
}

/** What the list shows, in the order it shows it: this site's own logins, logins of the same registrable domain, cards, and logins for other sites; each most recently used first. */
export type FillGroup = { id: "exact" | "parent" | "card" | "other"; title: string; items: NasWebFillItem[] };

/** The popover's groups for `items`, those matching `query` (name, username or hint, any case) only, and no group that is empty. */
export function groupByMatch(items: readonly NasWebFillItem[], query = ""): FillGroup[] {
  const needle = query.trim().toLowerCase();
  const kept = needle === "" ? items : items.filter((item) => [item.name, item.username, item.hint].some((field) => field?.toLowerCase().includes(needle)));
  const latest = (item: NasWebFillItem) => (item.last_used === undefined ? 0 : Date.parse(item.last_used.at));
  const byUse = (a: NasWebFillItem, b: NasWebFillItem) => latest(b) - latest(a) || a.name.localeCompare(b.name);
  const pick = (test: (item: NasWebFillItem) => boolean) => kept.filter(test).sort(byUse);
  const groups: FillGroup[] = [
    { id: "exact", title: "This site", items: pick((i) => i.type !== "card" && i.match === "exact") },
    { id: "parent", title: "Same domain", items: pick((i) => i.type !== "card" && i.match === "parent") },
    { id: "card", title: "Cards", items: pick((i) => i.type === "card") },
    { id: "other", title: "Other sites", items: pick((i) => i.type !== "card" && i.match === "other") },
  ];
  return groups.filter((group) => group.items.length > 0);
}
