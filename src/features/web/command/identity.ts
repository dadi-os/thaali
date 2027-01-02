import type { StageMark } from "./stage";

/** What the bar says about where the page came from. */
export type Identity = { kind: "secure" | "insecure" | "local" | "none"; scheme: string; host: string; rest: string; words: string };

/**
 * Reads a tab's address as the identity the bar shows: the host the page is served from, what comes before it (`scheme`, as `https://`) and all that comes after it (`rest`: the path, the query and the fragment),
 * and whether the connection is encrypted. The three parts put together are the whole address, as the field holds it. A page's own claims never enter into it.
 */
export function identityOf(url: string): Identity {
  if (url === "" || url === "about:blank") {
    return { kind: "none", scheme: "", host: "", rest: "", words: "A blank page" };
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { kind: "none", scheme: "", host: url, rest: "", words: "This address could not be read" };
  }
  const scheme = `${parsed.protocol}//`;
  const rest = `${parsed.pathname === "/" && parsed.search === "" && parsed.hash === "" ? "" : parsed.pathname}${parsed.search}${parsed.hash}`;
  const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol === "https:") {
    return { kind: "secure", scheme, host: parsed.host, rest, words: "The connection is encrypted" };
  }
  return { kind: local ? "local" : "insecure", scheme, host: parsed.host, rest, words: local ? "A page on this machine" : "The connection is not encrypted: what you send can be read" };
}

/** What the bar's key shows for a page at rest: a lock for an encrypted connection, a warning for one that is not, else the globe. */
export function identityMark(url: string): StageMark {
  const identity = identityOf(url);
  return { icon: identity.kind === "secure" ? "lock" : identity.kind === "insecure" ? "alert" : "globe", words: identity.words, warn: identity.kind === "insecure" };
}
