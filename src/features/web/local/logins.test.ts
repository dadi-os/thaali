import { describe, expect, it, vi } from "vitest";

vi.mock("../../../shared/api", () => ({ chaavi: {} }));
vi.mock("../../../shared/desktop/browser", () => ({ fillLocal: vi.fn() }));

import type { ChaaviItem, ChaaviUriMatch } from "../../../types/chaavi";
import { autofillItem, saveDecision, uriCovers } from "./logins";

/** A fixture login: made-up sites and names only. */
const login = (id: string, username: string | null, uris: Array<string | [string, ChaaviUriMatch]>, used?: string): ChaaviItem => ({
  id,
  name: `Item ${id}`,
  folderId: null,
  favorite: false,
  hasNotes: false,
  fields: [],
  revisionDate: null,
  lastUsed: used === undefined ? null : ({ at: used } as ChaaviItem["lastUsed"]),
  type: "login",
  login: { username, uris: uris.map((u) => (typeof u === "string" ? { uri: u, match: "default" } : { uri: u[0], match: u[1] })), hasPassword: true, hasTotp: false, passkeys: [] },
});

const card: ChaaviItem = { id: "c", name: "Card", folderId: null, favorite: false, hasNotes: false, fields: [], revisionDate: null, lastUsed: null, type: "card", card: { cardholderName: null, brand: null, expMonth: null, expYear: null, hasNumber: true, hasCode: true } };

describe("which saved website covers a page", () => {
  const page = new URL("https://login.example.test/signin?next=/home");
  it("follows the rule saved with the address", () => {
    expect(uriCovers(page, { uri: "https://www.example.test", match: "default" })).toBe(true);
    expect(uriCovers(page, { uri: "example.test", match: "domain" })).toBe(true);
    expect(uriCovers(page, { uri: "https://other.test", match: "default" })).toBe(false);
    expect(uriCovers(page, { uri: "https://login.example.test", match: "host" })).toBe(true);
    expect(uriCovers(page, { uri: "https://www.example.test", match: "host" })).toBe(false);
    expect(uriCovers(page, { uri: "https://login.example.test:8443", match: "host" })).toBe(false);
    expect(uriCovers(page, { uri: "https://login.example.test/signin", match: "startsWith" })).toBe(true);
    expect(uriCovers(page, { uri: "https://login.example.test/signin", match: "exact" })).toBe(false);
    expect(uriCovers(page, { uri: "https://login.example.test/signin?next=/home", match: "exact" })).toBe(true);
    expect(uriCovers(page, { uri: ".*", match: "regex" })).toBe(false);
    expect(uriCovers(page, { uri: "https://login.example.test", match: "never" })).toBe(false);
  });

  it("never covers an http page with a website saved as https, nor a lookalike domain", () => {
    expect(uriCovers(new URL("http://login.example.test/"), { uri: "https://login.example.test", match: "default" })).toBe(false);
    expect(uriCovers(new URL("https://login.example.test/"), { uri: "http://login.example.test", match: "default" })).toBe(true);
    expect(uriCovers(page, { uri: "https://example.test.evil.test", match: "default" })).toBe(false);
    expect(uriCovers(page, { uri: "androidapp://test.example", match: "default" })).toBe(false);
  });
});

describe("filling a sign-in form by itself", () => {
  it("fills the one login that covers the page", () => {
    expect(autofillItem("https://login.example.test/", [card, login("a", "ada", ["https://example.test"]), login("b", "bob", ["https://other.test"])])?.id).toBe("a");
  });

  it("fills nothing when several logins cover the page, or none", () => {
    expect(autofillItem("https://login.example.test/", [login("a", "ada", ["example.test"]), login("b", "bob", ["https://login.example.test"])])).toBeNull();
    expect(autofillItem("https://login.example.test/", [login("b", "bob", ["https://other.test"])])).toBeNull();
  });

  it("fills nothing on an http page, or on a page that is not an address", () => {
    expect(autofillItem("http://login.example.test/", [login("a", "ada", ["https://example.test"])])).toBeNull();
    expect(autofillItem("about:blank", [login("a", "ada", ["https://example.test"])])).toBeNull();
    expect(autofillItem("http://localhost:3000/", [login("a", "ada", [["http://localhost:3000", "host"]])])?.id).toBe("a");
  });
});

describe("what a submitted login is offered as", () => {
  const site = { host: "login.example.test", change: false };

  it("checks the login with the same username, so an equal password offers nothing and a different one offers Update", () => {
    const items = [login("a", "Ada@Example.test", ["https://example.test"]), login("b", "bob", ["https://example.test"])];
    const decision = saveDecision({ ...site, username: " ada@example.test" }, items);
    expect(decision).toMatchObject({ kind: "check", update: { id: "a" }, setUsername: false });
    expect(decision.kind === "check" && decision.items.map((i) => i.id)).toEqual(["a"]);
  });

  it("offers Save for a username the site has no login for", () => {
    expect(saveDecision({ ...site, username: "carol" }, [login("a", "ada", ["https://example.test"]), login("b", "bob", ["https://example.test"])])).toEqual({ kind: "save" });
    expect(saveDecision({ ...site, username: "ada" }, [login("a", "ada", ["https://other.test"])])).toEqual({ kind: "save" });
    expect(saveDecision({ ...site, username: "ada" }, [])).toEqual({ kind: "save" });
  });

  it("counts a login saved for a sibling host of the site, and ignores one saved as never", () => {
    expect(saveDecision({ ...site, username: "ada" }, [login("a", "ada", ["https://www.example.test"])])).toMatchObject({ kind: "check", update: { id: "a" } });
    expect(saveDecision({ ...site, username: "ada" }, [login("a", "ada", [["https://login.example.test", "never"]])])).toEqual({ kind: "save" });
  });

  it("with duplicates of one username, checks them all and updates the one filled here, else the one used last", () => {
    const items = [login("a", "ada", ["example.test"], "2026-01-01T00:00:00Z"), login("b", "ada", ["example.test"], "2026-06-01T00:00:00Z")];
    expect(saveDecision({ ...site, username: "ada" }, items)).toMatchObject({ kind: "check", update: { id: "b" } });
    expect(saveDecision({ ...site, username: "ada" }, items, "a")).toMatchObject({ kind: "check", update: { id: "a" } });
  });

  it("puts a username on the site's only login that has none", () => {
    expect(saveDecision({ ...site, username: "ada" }, [login("a", null, ["example.test"])])).toMatchObject({ kind: "check", update: { id: "a" }, setUsername: true });
  });

  it("for a password-only step, checks the login filled here, else the only one, else offers nothing it cannot place", () => {
    const two = [login("a", "ada", ["example.test"]), login("b", "bob", ["example.test"])];
    expect(saveDecision({ ...site, username: "" }, two, "b")).toMatchObject({ kind: "check", update: { id: "b" } });
    expect(saveDecision({ ...site, username: "" }, [two[0]!])).toMatchObject({ kind: "check", update: { id: "a" } });
    const unplaced = saveDecision({ ...site, username: "" }, two);
    expect(unplaced).toMatchObject({ kind: "check", update: null });
    expect(unplaced.kind === "check" && unplaced.items.map((i) => i.id)).toEqual(["a", "b"]);
  });

  it("offers a change form's new password as an Update of the login it belongs to", () => {
    const two = [login("a", "ada", ["example.test"]), login("b", "bob", ["example.test"])];
    expect(saveDecision({ host: site.host, change: true, username: "bob" }, two)).toMatchObject({ kind: "check", update: { id: "b" } });
    expect(saveDecision({ host: site.host, change: true, username: "" }, two, "a")).toMatchObject({ kind: "check", update: { id: "a" } });
    expect(saveDecision({ host: site.host, change: true, username: "someone" }, [two[0]!])).toMatchObject({ kind: "check", update: { id: "a" } });
  });
});
