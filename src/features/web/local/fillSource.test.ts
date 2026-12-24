import { describe, expect, it, vi } from "vitest";

vi.mock("../../../shared/api", () => ({ chaavi: {} }));
vi.mock("../../../shared/desktop/browser", () => ({ fillLocal: vi.fn() }));
vi.mock("./store", () => ({ noteFilled: vi.fn() }));

import type { ChaaviItem } from "../../../types/chaavi";
import { matchOf, registrableDomain, toFillItem } from "./fillSource";

describe("local fill offers", () => {
  it("relates a saved address to the page host", () => {
    expect(matchOf("www.github.com", "https://github.com/login")).toBe("exact");
    expect(matchOf("gist.github.com", "github.com")).toBe("parent");
    expect(matchOf("github.com", "https://gitlab.com")).toBe("other");
    expect(matchOf("github.com", "not a url ::")).toBe("other");
  });

  it("matches sibling hosts of one registrable domain, as an SSO page of the saved site", () => {
    expect(matchOf("auth.msu.edu", "https://student.msu.edu")).toBe("parent");
    expect(matchOf("auth.msu.edu", "msu.edu")).toBe("parent");
    expect(matchOf("auth.msu.edu", "https://evil-msu.edu")).toBe("other");
    expect(matchOf("a.example.co.uk", "https://b.example.co.uk")).toBe("parent");
    expect(matchOf("a.example.co.uk", "https://b.other.co.uk")).toBe("other");
  });

  it("reads the registrable domain", () => {
    expect(registrableDomain("auth.msu.edu")).toBe("msu.edu");
    expect(registrableDomain("www.bbc.co.uk")).toBe("bbc.co.uk");
    expect(registrableDomain("localhost")).toBe("localhost");
    expect(registrableDomain("10.0.0.1")).toBe("10.0.0.1");
  });

  it("offers a login with only non-secret facts", () => {
    const item = { id: "1", name: "GitHub", type: "login", lastUsed: null, login: { username: "me", uris: [{ uri: "https://github.com", match: null }], hasPassword: true, hasTotp: true, passkeys: [] } } as unknown as ChaaviItem;
    const offered = toFillItem(item, "github.com");
    expect(offered).toMatchObject({ id: "1", username: "me", match: "exact", has_totp: true });
    expect(JSON.stringify(offered)).not.toContain("password");
  });
});
