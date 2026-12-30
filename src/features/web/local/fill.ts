import type { ChaaviItem, ChaaviItemType, ChaaviLastUsed } from "../../../types/chaavi";
import { TYPE_META } from "../../chaavi/draft";
import type { NasWebTab } from "../../../types/nas";
import { registrableDomain, uriCovers } from "./logins";

/**
 * Filling a page from Chaavi: one list for every item type, opened only when the person asks (the key in the toolbar, the menu, Cmd/Ctrl+\).
 * Nothing is offered beside a field and nothing is filled by itself. The list is built from the vault catalog the app already holds, so it opens and
 * narrows without asking the box anything; only the fill itself reads Chaavi, in the Thaali process (`chaavi_fill.rs`), and no value passes through here.
 */

/** One thing Chaavi can fill a page with: an item's id and what is safe to say about it. Never a value Chaavi keeps secret. */
export type FillEntry = {
  id: string;
  name: string;
  type: ChaaviItemType;
  /** The line under the name: a login's username, a card's brand and expiry, an identity's name and city. Empty when there is nothing to say. */
  detail: string;
  /** A login whose saved website covers the page, by the rule saved with it. */
  here: boolean;
  /** For a login that does not cover the page: the site it is saved for (empty when it has none). It asks before it fills. Null otherwise. */
  elsewhere: string | null;
  /** For a login: where its site's icon loads from (see {@link siteIcons}), or null when no open tab is on that site. The item's type glyph stands in. */
  icon: string | null;
  lastUsed: ChaaviLastUsed | null;
};

/** What the fill list shows. */
export type FillState =
  /** The vault's entries, and the item types the page has fields for. */
  | { kind: "list"; entries: FillEntry[]; page: ChaaviItemType[] }
  | { kind: "loading" }
  /** Chaavi is locked: the person confirms they own this computer, then the list is read again. */
  | { kind: "locked" }
  | { kind: "unreachable" }
  /** The page is not served over https, so nothing is filled into it. */
  | { kind: "insecure" };

/** The most rows the list shows at once; the rest are scrolled to, by the wheel or the arrow keys. */
export const FILL_ROWS = 6;

/**
 * Finds a site's icon among the tabs the app already holds: the icon Nas serves for a tab on the same host, else for one on the same registrable domain.
 * Nothing is fetched to learn it, from the site or anyone else; a site with no tab has no icon. `loadable` makes Nas's address one an image can load.
 */
export function siteIcons(tabs: readonly NasWebTab[], loadable: (favicon: string) => string): (host: string) => string | null {
  const byHost = new Map<string, string>();
  const byDomain = new Map<string, string>();
  for (const tab of tabs) {
    if (tab.kind !== "web" || tab.favicon_url === undefined) {
      continue;
    }
    const host = hostOf(tab.url);
    if (!byHost.has(host)) {
      byHost.set(host, tab.favicon_url);
    }
    if (!byDomain.has(registrableDomain(host))) {
      byDomain.set(registrableDomain(host), tab.favicon_url);
    }
  }
  return (host) => {
    const found = byHost.get(host) ?? byDomain.get(registrableDomain(host));
    return found === undefined ? null : loadable(found);
  };
}

const join = (...parts: Array<string | null | undefined>) => parts.filter((part) => part !== null && part !== undefined && part.trim() !== "").join(" · ");

function hostOf(uri: string): string {
  try {
    return new URL(uri.includes("://") ? uri : `https://${uri}`).hostname.replace(/^www\./, "");
  } catch {
    return uri;
  }
}

/** What an item says under its name. */
function detailOf(item: ChaaviItem): string {
  switch (item.type) {
    case "login":
      return item.login.username ?? "";
    case "card":
      return join(item.card.brand, item.card.expMonth !== null && item.card.expYear !== null ? `${item.card.expMonth.padStart(2, "0")}/${item.card.expYear.slice(-2)}` : null);
    case "identity":
      return join([item.identity.firstName, item.identity.lastName].filter((part) => part !== null).join(" "), item.identity.city);
    case "bankAccount":
      return join(item.bankAccount.bankName, item.bankAccount.accountType);
    case "driversLicense":
      return join(item.driversLicense.issuingState, item.driversLicense.issuingCountry);
    case "passport":
      return join(item.passport.issuingCountry ?? item.passport.nationality);
    case "sshKey":
      return item.sshKey.keyFingerprint ?? "";
    case "note":
      return "";
  }
}

/** Whether the item holds anything a page could be filled with. */
function fills(item: ChaaviItem): boolean {
  switch (item.type) {
    case "login":
      return item.login.hasPassword || item.login.hasTotp || (item.login.username ?? "") !== "";
    case "note":
      return item.hasNotes;
    case "sshKey":
      return (item.sshKey.publicKey ?? "") !== "";
    default:
      return true;
  }
}

/** Every item of the vault that can fill something, as the list shows it for the page at `pageUrl`. `iconOf` is {@link siteIcons}' answer for a host. */
export function fillEntries(items: readonly ChaaviItem[], pageUrl: string, iconOf: (host: string) => string | null = () => null): FillEntry[] {
  let page: URL | null;
  try {
    page = new URL(pageUrl);
  } catch {
    page = null;
  }
  return items.filter(fills).map((item) => {
    const here = item.type === "login" && page !== null && item.login.uris.some((uri) => uriCovers(page, uri));
    const elsewhere = item.type === "login" && !here ? hostOf(item.login.uris[0]?.uri ?? "") : null;
    const site = item.type === "login" ? hostOf(item.login.uris.find((uri) => here && page !== null && uriCovers(page, uri))?.uri ?? item.login.uris[0]?.uri ?? "") : "";
    return { id: item.id, name: item.name, type: item.type, detail: detailOf(item), here, elsewhere, icon: site === "" ? null : iconOf(site), lastUsed: item.lastUsed };
  });
}

const usedAt = (entry: FillEntry) => (entry.lastUsed === null ? 0 : Date.parse(entry.lastUsed.at));

/**
 * The rows for what is typed. With nothing typed: this site's logins and the items of the types the page has fields for (a checkout's cards, a sign-up's
 * identities), what the page asks for first. With something typed: every item whose name, detail, site or type holds each word, the same ones first and a
 * match in the name before one elsewhere. Then most recently used first, then by name. Every match is a row.
 */
export function fillRows(entries: readonly FillEntry[], page: readonly ChaaviItemType[], query: string): FillEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter((word) => word !== "");
  const suggested = (entry: FillEntry) => (entry.type === "login" ? entry.here : page.includes(entry.type));
  const text = (entry: FillEntry) => [entry.name, entry.detail, entry.elsewhere ?? "", TYPE_META[entry.type].one].join(" ").toLowerCase();
  const kept = words.length === 0 ? entries.filter(suggested) : entries.filter((entry) => words.every((word) => text(entry).includes(word)));
  const asked = (entry: FillEntry) => (!suggested(entry) ? page.length + 1 : page.includes(entry.type) ? page.indexOf(entry.type) : page.length);
  const named = (entry: FillEntry) => (words.every((word) => entry.name.toLowerCase().includes(word)) ? 0 : 1);
  return [...kept].sort((a, b) => asked(a) - asked(b) || named(a) - named(b) || usedAt(b) - usedAt(a) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

const FIELDS: Record<ChaaviItemType, string> = {
  login: "sign-in fields",
  card: "card fields",
  identity: "name or address fields",
  bankAccount: "bank account fields",
  driversLicense: "license fields",
  passport: "passport fields",
  note: "text field to put it in",
  sshKey: "text field to put it in",
};

/** What to say when a fill found nothing on the page to write into. */
export function nothingToFill(type: ChaaviItemType): string {
  return `This page has no ${FIELDS[type]}.`;
}
