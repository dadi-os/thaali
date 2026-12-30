import type { ChaaviItem, ChaaviUri } from "../../../types/chaavi";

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

/** How a saved address relates to the page's host: the same host, another host under the same registrable domain (a sign-in page of the same institution), or another site. */
export function matchOf(pageHost: string, savedUri: string): "exact" | "parent" | "other" {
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

/** A Chaavi login item. */
export type LoginItem = Extract<ChaaviItem, { type: "login" }>;

const logins = (items: readonly ChaaviItem[]): LoginItem[] => items.filter((item): item is LoginItem => item.type === "login");

/** Pages a fill may go to: https, or plain http on this machine's own loopback. */
export function fillable(page: URL): boolean {
  return page.protocol === "https:" || (page.protocol === "http:" && (page.hostname === "localhost" || page.hostname === "127.0.0.1"));
}

/**
 * Whether a saved website covers the page, by the rule saved with it (the Bitwarden ones): `default` and `domain` the same registrable domain, `host` the
 * same host and port, `startsWith` and `exact` the address itself. A `regex` or `never` rule covers nothing, nor does a website saved as https cover an
 * http page. A login that covers the page is offered as this site's; any other is another site's, and asks before it fills.
 */
export function uriCovers(page: URL, saved: ChaaviUri): boolean {
  if (saved.match === "never" || saved.match === "regex") {
    return false;
  }
  let at: URL;
  try {
    at = new URL(saved.uri.includes("://") ? saved.uri : `https://${saved.uri}`);
  } catch {
    return false;
  }
  if ((at.protocol !== "https:" && at.protocol !== "http:") || (at.protocol === "https:" && page.protocol !== "https:")) {
    return false;
  }
  switch (saved.match) {
    case "exact":
      return page.href === at.href;
    case "startsWith":
      return page.href.startsWith(at.href);
    case "host":
      return page.host === at.host;
    default:
      return registrableDomain(page.hostname) === registrableDomain(at.hostname);
  }
}

/**
 * The Chaavi logins whose passkey can answer a page's request for the site `rpId`: the passkey is for exactly that site and, when the site named the
 * credentials it accepts (`allow`), is one of them. Chaavi serves a login's first passkey, so that is the one looked at.
 */
export function passkeyItems(ask: { rpId: string; allow: readonly string[] }, items: readonly ChaaviItem[]): LoginItem[] {
  return logins(items).filter((item) => {
    const [passkey] = item.login.passkeys;
    return passkey !== undefined && passkey.rpId === ask.rpId && (ask.allow.length === 0 || ask.allow.includes(passkey.credentialId));
  });
}

/**
 * Where a new passkey for the page at `pageUrl` could be kept besides a new login: the Chaavi logins whose website covers the page and that hold no passkey
 * yet (a login keeps one passkey, and a new one never replaces it). A login with the passkey's account name comes first.
 */
export function passkeyHomes(pageUrl: string, userName: string, items: readonly ChaaviItem[]): LoginItem[] {
  let page: URL;
  try {
    page = new URL(pageUrl);
  } catch {
    return [];
  }
  const same = (item: LoginItem) => (item.login.username ?? "").toLowerCase() === userName.toLowerCase();
  return logins(items)
    .filter((item) => item.login.passkeys.length === 0 && item.login.uris.some((uri) => uriCovers(page, uri)))
    .sort((a, b) => Number(same(b)) - Number(same(a)));
}

/** Whether Chaavi already holds one of the passkeys the site says the account has (`exclude`), for the site `rpId`: the site wants no second one. */
export function holdsPasskey(ask: { rpId: string; exclude: readonly string[] }, items: readonly ChaaviItem[]): boolean {
  return logins(items).some((item) => item.login.passkeys.some((passkey) => passkey.rpId === ask.rpId && ask.exclude.includes(passkey.credentialId)));
}

/** A login a page submitted and moved on from; `change` when it was a password change form and the password is the new one. */
export type SubmittedLogin = { host: string; username: string; change: boolean };

/**
 * What to offer for a submitted login:
 * - `save`: no login of the site has this username;
 * - `check`: the submitted password is compared with `items`; one of them holding it means Chaavi has it already and nothing is offered, else `update` is
 *   offered (its password replaced, and its username set when `setUsername`), or nothing when `update` is null because it cannot be told which login it is;
 * - `none`: nothing to offer.
 */
export type SaveDecision = { kind: "none" } | { kind: "save" } | { kind: "check"; items: LoginItem[]; update: LoginItem | null; setUsername: boolean };

const sameName = (a: string | null | undefined, b: string) => (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();
const latest = (item: LoginItem) => (item.lastUsed === null ? 0 : Date.parse(item.lastUsed.at));

/**
 * Decides {@link SaveDecision} for `submitted` against the vault's logins for the site (any of its websites on the same registrable domain, whatever its
 * rule, so a login saved for a sibling sign-in host still counts). `lastFilled` is the item this tab was last filled from.
 * - The username matches one or more logins (case and spaces aside): check those; update the one last filled into the tab, else the one used most recently.
 * - The username matches none, but exactly one login of the site has no username: check it, and update it with the username too.
 * - No username was on the page (a password-only second step), or it is a change form whose username matches nothing: check the login last filled into
 *   the tab, else the site's only login; with several and none filled, check them all and offer nothing when none holds it.
 * - Otherwise this is another account (or the site's first): save it.
 */
export function saveDecision(submitted: SubmittedLogin, items: readonly ChaaviItem[], lastFilled?: string): SaveDecision {
  const site = logins(items).filter((item) => item.login.uris.some((uri) => uri.match !== "never" && matchOf(submitted.host, uri.uri) !== "other"));
  const filled = site.find((item) => item.id === lastFilled);
  if (submitted.username.trim() !== "") {
    const same = site.filter((item) => sameName(item.login.username, submitted.username));
    if (same.length > 0) {
      const update = same.find((item) => item.id === lastFilled) ?? [...same].sort((a, b) => latest(b) - latest(a))[0]!;
      return { kind: "check", items: same, update, setUsername: false };
    }
    const unnamed = site.filter((item) => (item.login.username ?? "").trim() === "");
    if (unnamed.length === 1) {
      return { kind: "check", items: unnamed, update: unnamed[0]!, setUsername: true };
    }
    if (!submitted.change) {
      return { kind: "save" };
    }
  }
  if (site.length === 0) {
    return { kind: "save" };
  }
  if (filled !== undefined) {
    return { kind: "check", items: [filled], update: filled, setUsername: false };
  }
  return site.length === 1 ? { kind: "check", items: site, update: site[0]!, setUsername: false } : { kind: "check", items: site, update: null, setUsername: false };
}
