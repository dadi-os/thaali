import { describe, expect, it, vi } from "vitest";

vi.mock("../../../shared/api", () => ({ chaavi: {} }));
vi.mock("../../../shared/desktop/browser", () => ({ fillLocal: vi.fn() }));

import type { ChaaviItem } from "../../../types/chaavi";
import { matchOf, toFillItem } from "./fillSource";

describe("local fill offers", () => {
  it("relates a saved address to the page host", () => {
    expect(matchOf("www.github.com", "https://github.com/login")).toBe("exact");
    expect(matchOf("gist.github.com", "github.com")).toBe("parent");
    expect(matchOf("github.com", "https://gitlab.com")).toBe("other");
    expect(matchOf("github.com", "not a url ::")).toBe("other");
  });

  it("offers a login with only non-secret facts", () => {
    const item = { id: "1", name: "GitHub", type: "login", lastUsed: null, login: { username: "me", uris: [{ uri: "https://github.com", match: null }], hasPassword: true, hasTotp: true, passkeys: [] } } as unknown as ChaaviItem;
    const offered = toFillItem(item, "github.com");
    expect(offered).toMatchObject({ id: "1", username: "me", match: "exact", has_totp: true });
    expect(JSON.stringify(offered)).not.toContain("password");
  });
});
