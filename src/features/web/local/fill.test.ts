import { describe, expect, it } from "vitest";
import type { ChaaviItem, ChaaviItemType, ChaaviUriMatch } from "../../../types/chaavi";
import type { NasWebTab } from "../../../types/nas";
import { fillEntries, fillRows, nothingToFill, siteIcons } from "./fill";

// Fixture items: made-up sites, names and people only.
const base = (id: string, name: string, used?: string) => ({ id, name, folderId: null, favorite: false, hasNotes: false, fields: [], revisionDate: null, lastUsed: used === undefined ? null : ({ at: used, by: "thaali", how: "login" } as const) });
const login = (id: string, name: string, username: string, uri: string | [string, ChaaviUriMatch], used?: string): ChaaviItem => ({
  ...base(id, name, used),
  type: "login",
  login: { username, uris: [typeof uri === "string" ? { uri, match: "default" } : { uri: uri[0], match: uri[1] }], hasPassword: true, hasTotp: false, passkeys: [] },
});
const card: ChaaviItem = { ...base("card", "Everyday card", "2026-11-01T10:00:00Z"), type: "card", card: { cardholderName: "Robin Sample", brand: "Visa", expMonth: "8", expYear: "2031", hasNumber: true, hasCode: true } };
const person: ChaaviItem = {
  ...base("me", "Home"),
  type: "identity",
  identity: { title: null, firstName: "Robin", middleName: null, lastName: "Sample", address1: "12 Example Way", address2: null, address3: null, city: "London", state: null, postalCode: null, country: null, company: null, email: null, phone: null, username: null, hasSsn: false, hasPassportNumber: false, hasLicenseNumber: false },
};
const note: ChaaviItem = { ...base("note", "Gate code"), hasNotes: true, type: "note" };
const emptyNote: ChaaviItem = { ...base("blank", "Empty note"), type: "note" };
const key: ChaaviItem = { ...base("key", "Laptop key"), type: "sshKey", sshKey: { publicKey: "ssh-ed25519 AAAAfixture", keyFingerprint: "SHA256:fixture", hasPrivateKey: true } };
const VAULT = [login("a", "Example", "robin", "https://example.test", "2026-12-01T10:00:00Z"), login("b", "Example work", "robin@work.test", "https://login.example.test", "2026-12-20T10:00:00Z"), login("c", "Other", "robin", "https://other.test"), card, person, note, emptyNote, key];
const PAGE = "https://login.example.test/signin";
const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id);

describe("what the vault can fill a page with", () => {
  const entries = fillEntries(VAULT, PAGE);

  it("lists every item type with what is safe to say about it, and nothing that holds nothing to fill", () => {
    expect(ids(entries)).toEqual(["a", "b", "c", "card", "me", "note", "key"]);
    expect(entries.map((entry) => entry.detail)).toEqual(["robin", "robin@work.test", "robin", "Visa · 08/31", "Robin Sample · London", "", "SHA256:fixture"]);
    expect(JSON.stringify(entries)).not.toContain("AAAAfixture");
  });

  it("tells this site's logins from another site's by the rule saved with each address", () => {
    expect(entries.filter((entry) => entry.here).map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(entries.find((entry) => entry.id === "c")).toMatchObject({ here: false, elsewhere: "other.test" });
    expect(entries.find((entry) => entry.id === "card")).toMatchObject({ here: false, elsewhere: null });
    const strict = fillEntries([login("h", "Host only", "robin", ["https://www.example.test", "host"]), login("n", "Never", "robin", ["https://login.example.test", "never"])], PAGE);
    expect(strict.map((entry) => entry.elsewhere)).toEqual(["example.test", "login.example.test"]);
    expect(fillEntries([login("a", "Example", "robin", "https://example.test")], "http://login.example.test/")[0]).toMatchObject({ here: false, elsewhere: "example.test" });
  });
});

describe("a login's site icon", () => {
  const tab = (id: string, url: string, favicon?: string) => ({ id, kind: "web", url, favicon_url: favicon }) as NasWebTab;
  const icons = siteIcons([tab("t1", "https://login.example.test/signin", "/web/tabs/t1/favicon?v=1"), tab("t2", "https://www.other.test/", "/web/tabs/t2/favicon?v=3"), tab("t3", "https://plain.test/")], (favicon) => `box:${favicon}`);

  it("is the one an open tab on the same host has, else one on the same site, served by the box", () => {
    expect(icons("login.example.test")).toBe("box:/web/tabs/t1/favicon?v=1");
    expect(icons("example.test")).toBe("box:/web/tabs/t1/favicon?v=1");
    expect(icons("other.test")).toBe("box:/web/tabs/t2/favicon?v=3");
  });

  it("is nothing for a site with no tab, a tab with no icon, and an item that is not a login", () => {
    expect([icons("plain.test"), icons("nowhere.test")]).toEqual([null, null]);
    const entries = fillEntries(VAULT, PAGE, icons);
    expect(entries.map((entry) => entry.icon)).toEqual(["box:/web/tabs/t1/favicon?v=1", "box:/web/tabs/t1/favicon?v=1", "box:/web/tabs/t2/favicon?v=3", null, null, null, null]);
    expect(fillEntries(VAULT, PAGE).every((entry) => entry.icon === null)).toBe(true);
  });
});

describe("the rows of the fill list", () => {
  const entries = fillEntries(VAULT, PAGE);
  const rows = (page: ChaaviItemType[], query = "") => ids(fillRows(entries, page, query));

  it("shows little until something is typed: this site's logins, most recently used first", () => {
    expect(rows(["login"])).toEqual(["b", "a"]);
    expect(rows([])).toEqual(["b", "a"]);
  });

  it("puts what the page has fields for first", () => {
    expect(rows(["card"])).toEqual(["card", "b", "a"]);
    expect(rows(["login", "card", "identity"])).toEqual(["b", "a", "card", "me"]);
  });

  it("searches the whole vault, every type, by name, detail, site or type", () => {
    expect(rows(["login"], "robin")).toEqual(["b", "a", "me", "c"]);
    expect(rows(["login"], "example")).toEqual(["b", "a"]);
    expect(rows(["card", "identity"], "a")).toEqual(["card", "me", "b", "a", "note", "key"]);
    expect(rows(["login"], "other")).toEqual(["c"]);
    expect(rows(["login"], "gate")).toEqual(["note"]);
    expect(rows(["login"], "ssh")).toEqual(["key"]);
    expect(rows(["login"], "VISA 08")).toEqual(["card"]);
    expect(rows(["login"], "nothing like it")).toEqual([]);
  });

  it("makes every match a row, in order", () => {
    const many = fillEntries(Array.from({ length: 20 }, (_, i) => login(`l${i}`, `Login ${String(i).padStart(2, "0")}`, "robin", "https://example.test")), PAGE);
    const shown = fillRows(many, ["login"], "");
    expect(shown.length).toBe(20);
    expect([shown[0]!.name, shown[19]!.name]).toEqual(["Login 00", "Login 19"]);
  });
});

it("says what the page lacked when nothing was filled", () => {
  expect(nothingToFill("card")).toBe("This page has no card fields.");
  expect(nothingToFill("login")).toBe("This page has no sign-in fields.");
});
