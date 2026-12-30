import type { ChaaviItem, ChaaviUri } from "../../../types/chaavi";
import { matchOf, registrableDomain } from "./fillSource";

/** A Chaavi login item. */
export type LoginItem = Extract<ChaaviItem, { type: "login" }>;

const logins = (items: readonly ChaaviItem[]): LoginItem[] => items.filter((item): item is LoginItem => item.type === "login");

/** Pages a fill may go to: https, or plain http on this machine's own loopback. */
function fillable(page: URL): boolean {
  return page.protocol === "https:" || (page.protocol === "http:" && (page.hostname === "localhost" || page.hostname === "127.0.0.1"));
}

/**
 * Whether a saved website covers the page for a fill nobody asked for, by the rule saved with it (the Bitwarden ones): `default` and `domain` the same
 * registrable domain, `host` the same host and port, `startsWith` and `exact` the address itself. A `regex` or `never` rule never fills by itself, nor does
 * an http page for a website saved as https.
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

/** The one login to fill into the page at `pageUrl` without asking: the only login with a password whose website covers the page. Several, or none, fill nothing. */
export function autofillItem(pageUrl: string, items: readonly ChaaviItem[]): LoginItem | null {
  let page: URL;
  try {
    page = new URL(pageUrl);
  } catch {
    return null;
  }
  if (!fillable(page)) {
    return null;
  }
  const covering = logins(items).filter((item) => item.login.hasPassword && item.login.uris.some((uri) => uriCovers(page, uri)));
  return covering.length === 1 ? covering[0]! : null;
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
