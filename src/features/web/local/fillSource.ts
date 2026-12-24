import { chaavi } from "../../../shared/api";
import { fillLocal } from "../../../shared/desktop/browser";
import type { ChaaviItem } from "../../../types/chaavi";
import type { NasWebFieldFocus, NasWebFillItem } from "../../../types/nas";
import type { FillSource } from "../viewer/fill";
import { noteFilled } from "./store";

/** Second-level labels under which a registered name takes three labels (`example.co.uk`); the few that matter, since there is no public-suffix list in the app. */
const SECOND_LEVEL = new Set(["co", "com", "org", "net", "ac", "edu", "gov"]);

/** The registrable domain of a host: `auth.msu.edu` and `student.msu.edu` are both `msu.edu`; `www.bbc.co.uk` is `bbc.co.uk`. An address (IP) or a name with no dot is its own. */
export function registrableDomain(host: string): string {
  const name = host.toLowerCase().replace(/\.$/, "");
  if (/^[\d.]+$/.test(name) || name.includes(":") || !name.includes(".")) {
    return name;
  }
  const labels = name.split(".");
  const take = labels.length > 2 && labels[labels.length - 1]!.length === 2 && SECOND_LEVEL.has(labels[labels.length - 2]!) ? 3 : 2;
  return labels.slice(-take).join(".");
}

/** How an item's saved address relates to the page's host: the same host, another host under the same registrable domain (a sign-in page of the same institution), or another site. */
export function matchOf(pageHost: string, savedUri: string): NasWebFillItem["match"] {
  let saved: string;
  try {
    saved = new URL(savedUri.includes("://") ? savedUri : `https://${savedUri}`).hostname.replace(/^www\./, "");
  } catch {
    return "other";
  }
  const page = pageHost.replace(/^www\./, "");
  if (saved === page) {
    return "exact";
  }
  return registrableDomain(saved) === registrableDomain(page) ? "parent" : "other";
}

/** The best relation among an item's addresses. */
function bestMatch(pageHost: string, uris: readonly string[]): NasWebFillItem["match"] {
  const rank = { exact: 0, parent: 1, other: 2 } as const;
  return uris.map((uri) => matchOf(pageHost, uri)).sort((a, b) => rank[a] - rank[b])[0] ?? "other";
}

/** The non-secret facts of a catalog item that the popover shows. Never a value. */
export function toFillItem(item: ChaaviItem, pageHost: string): NasWebFillItem | null {
  if (item.type === "login") {
    return { id: item.id, name: item.name, username: item.login.username ?? undefined, type: "login", match: bestMatch(pageHost, item.login.uris.map((u) => u.uri)), last_used: item.lastUsed ?? undefined, has_totp: item.login.hasTotp };
  }
  if (item.type === "card") {
    return { id: item.id, name: item.name, type: "card", match: "other", hint: item.card.brand ?? undefined, last_used: item.lastUsed ?? undefined };
  }
  return null;
}

/**
 * Chaavi fill for a page running on this device. The offer lists non-secret facts from the vault catalog; filling asks the engine to read the secret in the Thaali
 * process and write it into the page, so no value passes through React.
 */
export function localFillSource(tab: string, pageHost: () => string): FillSource {
  return {
    async offer(focus: NasWebFieldFocus) {
      const host = pageHost();
      const { items } = await chaavi.listItems();
      const offered = items.flatMap((item) => toFillItem(item, host) ?? []);
      const logins = offered.filter((i) => i.type === "login");
      const wanted = focus.kind === "payment" ? offered.filter((i) => i.type === "card") : focus.kind === "otp" ? logins.filter((i) => i.has_totp === true).map((i) => ({ ...i, type: "totp" as const })) : logins;
      return { offer: `${tab}:${host}`, items: wanted };
    },
    async fill(offer, item, confirmOrigin) {
      const host = confirmOrigin ?? offer.slice(offer.indexOf(":") + 1);
      const result = await fillLocal(tab, item.id, item.type, host);
      if (item.type === "login" && result.filled.includes("password")) {
        noteFilled(tab, item.id);
      }
    },
  };
}
