// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../shared/api", () => ({ chaavi: { listItems: vi.fn() } }));
vi.mock("../../../contexts/toasts", () => ({ pushToast: vi.fn() }));
vi.mock("../../../shared/desktop/owner", () => ({ confirmOwner: vi.fn() }));

import { getNote } from "../../../contexts/note";
import { getPrompts, pressPrompt, resetPrompts } from "../../../contexts/prompts";
import { pushToast } from "../../../contexts/toasts";
import { chaavi } from "../../../shared/api";
import { setBrowserEngine, type BrowserEngine } from "../../../shared/desktop/browser";
import { confirmOwner } from "../../../shared/desktop/owner";
import type { ChaaviItem } from "../../../types/chaavi";
import { applyBrowserEvent, localVersion, noteFilled, offerOf, resetLocal, subscribeLocal } from "./store";
import { useChaaviLogins } from "./useChaaviLogins";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A fixture login on a made-up site. */
const login = (id: string, username: string, uri = "https://example.test"): ChaaviItem => ({
  id,
  name: `Item ${id}`,
  folderId: null,
  favorite: false,
  hasNotes: false,
  fields: [],
  revisionDate: null,
  lastUsed: null,
  type: "login",
  login: { username, uris: [{ uri, match: "default" }], hasPassword: true, hasTotp: false, passkeys: [] },
});

const engine = { loginMatches: vi.fn(), saveLogin: vi.fn(), dropLogin: vi.fn(), answerPasskey: vi.fn(), makePasskey: vi.fn() };

/** A fixture login holding a passkey for a made-up site. */
const withPasskey = (id: string, rpId: string, credentialId: string): ChaaviItem => {
  const item = login(id, "ada");
  return item.type === "login" ? { ...item, login: { ...item.login, passkeys: [{ credentialId, rpId, userName: `${id}@example.test`, creationDate: null }] } } : item;
};
const asksForPasskey = (allow: string[] = []) => act(async () => applyBrowserEvent({ kind: "passkey", tab: "t1", op: "get", rp_id: "example.test", allow, exclude: [], user_name: "", request: "7" }));
const asksToMakePasskey = (exclude: string[] = []) => act(async () => applyBrowserEvent({ kind: "passkey", tab: "t1", op: "create", rp_id: "example.test", allow: [], exclude, user_name: "ada", request: "8" }));
let root: Root;
const URL_ = "https://login.example.test/signin";

function Harness({ ours }: { ours: boolean }) {
  useSyncExternalStore(subscribeLocal, localVersion);
  useChaaviLogins({ tab: "t1", url: URL_, ours });
  return null;
}

const mount = async (ours = true) => {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<QueryClientProvider client={new QueryClient()}><Harness ours={ours} /></QueryClientProvider>));
};
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
const items = (...list: ChaaviItem[]) => vi.mocked(chaavi.listItems).mockResolvedValue({ items: list } as Awaited<ReturnType<typeof chaavi.listItems>>);

beforeEach(() => {
  vi.clearAllMocks();
  resetLocal();
  resetPrompts();
  engine.dropLogin.mockResolvedValue(undefined);
  engine.answerPasskey.mockResolvedValue(undefined);
  engine.makePasskey.mockResolvedValue(undefined);
  vi.mocked(confirmOwner).mockResolvedValue(undefined);
  engine.saveLogin.mockResolvedValue(undefined);
  engine.loginMatches.mockResolvedValue(null);
  setBrowserEngine(engine as unknown as BrowserEngine);
});
afterEach(() => act(() => root.unmount()));

describe("offering a submitted login", () => {
  const submit = (username: string, change = false) => act(async () => applyBrowserEvent({ kind: "login_submitted", tab: "t1", host: "login.example.test", username, change }));

  it("offers nothing when Chaavi holds the submitted password for that username already", async () => {
    items(login("a", "ada"));
    engine.loginMatches.mockResolvedValue("a");
    await mount();
    await submit("ada");
    await settle();
    expect(engine.loginMatches).toHaveBeenCalledWith("t1", ["a"]);
    expect(getPrompts()).toEqual([]);
    expect(engine.dropLogin).toHaveBeenCalledWith("t1");
    expect(offerOf("t1")).toBeUndefined();
  });

  it("offers Update when the password differs, and confirms in place once Chaavi took it", async () => {
    items(login("a", "ada"));
    await mount();
    await submit("ada");
    await settle();
    const [prompt] = getPrompts();
    expect(prompt).toMatchObject({ title: "Update the password in Chaavi?", body: "Item a · ada on login.example.test" });
    await act(async () => pressPrompt(prompt!.id, 0));
    await settle();
    expect(engine.saveLogin).toHaveBeenCalledWith("t1", "a", false);
    expect(getNote()?.text).toBe("Password updated in Chaavi");
    expect(offerOf("t1")).toBeUndefined();
    expect(pushToast).not.toHaveBeenCalled();
  });

  it("offers Save for a new username, and a failed write is a toast", async () => {
    items(login("a", "ada"));
    engine.saveLogin.mockRejectedValue(new Error("vault_locked: Chaavi is locked"));
    await mount();
    await submit("carol");
    await settle();
    const [prompt] = getPrompts();
    expect(prompt).toMatchObject({ title: "Save login to Chaavi?", body: "carol on login.example.test" });
    expect(engine.loginMatches).not.toHaveBeenCalled();
    await act(async () => pressPrompt(prompt!.id, 0));
    await settle();
    expect(engine.saveLogin).toHaveBeenCalledWith("t1", undefined, undefined);
    expect(pushToast).toHaveBeenCalledWith(expect.objectContaining({ tone: "error", title: "Couldn’t save the login" }));
  });

  it("offers a change form's new password as an Update of the login filled here", async () => {
    items(login("a", "ada"), login("b", "bob"));
    await mount();
    // Filled from "b" by hand earlier (the fill source remembers it); then the change form is submitted with no username on it.
    noteFilled("t1", "b");
    await submit("", true);
    await settle();
    expect(engine.loginMatches).toHaveBeenCalledWith("t1", ["b"]);
    expect(getPrompts()[0]).toMatchObject({ title: "Update the password in Chaavi?" });
  });

  it("offers nothing when Chaavi cannot be read", async () => {
    vi.mocked(chaavi.listItems).mockRejectedValue(new Error("chaavi_unreachable: no route"));
    await mount();
    await submit("ada");
    await settle();
    expect(getPrompts()).toEqual([]);
    expect(engine.dropLogin).toHaveBeenCalled();
  });
});

describe("a page asking for a passkey", () => {
  it("offers the site's Chaavi passkey and uses it after the owner check", async () => {
    items(withPasskey("a", "example.test", "QQ=="), withPasskey("b", "other.test", "Qg=="));
    await mount();
    await asksForPasskey();
    await settle();
    const [prompt] = getPrompts();
    expect(prompt).toMatchObject({ title: "Sign in to example.test with a passkey?", body: "Item a · a@example.test" });
    expect(prompt!.actions!.map((x) => x.label)).toEqual(["Use passkey", "Not now"]);
    expect(prompt!.visibleMs).toBeUndefined();
    await act(async () => pressPrompt(prompt!.id, 0));
    await settle();
    expect(confirmOwner).toHaveBeenCalledWith("sign in to example.test with a passkey");
    expect(engine.answerPasskey).toHaveBeenCalledTimes(1);
    expect(engine.answerPasskey).toHaveBeenCalledWith("t1", "7", "a");
    expect(getPrompts()).toEqual([]);
  });

  it("offers only a passkey the site accepts, one button each when there are several", async () => {
    items(withPasskey("a", "example.test", "QQ=="), withPasskey("b", "example.test", "Qg=="), withPasskey("c", "example.test", "Qw=="));
    await mount();
    await asksForPasskey(["Qg==", "Qw=="]);
    await settle();
    const [prompt] = getPrompts();
    expect(prompt!.body).toBeUndefined();
    expect(prompt!.actions!.map((x) => x.label)).toEqual(["b@example.test", "c@example.test", "Not now"]);
    await act(async () => pressPrompt(prompt!.id, 1));
    await settle();
    expect(engine.answerPasskey).toHaveBeenCalledWith("t1", "7", "c");
  });

  it("refuses the request when Chaavi holds no passkey for the site, and says so", async () => {
    items(withPasskey("b", "other.test", "Qg=="), login("a", "ada"));
    await mount();
    await asksForPasskey();
    await settle();
    expect(getPrompts()).toEqual([]);
    expect(engine.answerPasskey).toHaveBeenCalledWith("t1", "7");
    expect(vi.mocked(pushToast).mock.calls[0]![0]).toMatchObject({ tone: "info", title: "Chaavi holds no passkey for example.test" });
  });

  it("refuses the request on Not now, and when the owner check is cancelled", async () => {
    items(withPasskey("a", "example.test", "QQ=="));
    await mount();
    await asksForPasskey();
    await settle();
    await act(async () => pressPrompt(getPrompts()[0]!.id, 1));
    expect(engine.answerPasskey).toHaveBeenLastCalledWith("t1", "7");
    expect(confirmOwner).not.toHaveBeenCalled();

    vi.mocked(confirmOwner).mockRejectedValue(new Error("canceled"));
    await asksForPasskey();
    await settle();
    await act(async () => pressPrompt(getPrompts()[0]!.id, 0));
    await settle();
    expect(engine.answerPasskey).toHaveBeenLastCalledWith("t1", "7");
    expect(engine.answerPasskey).not.toHaveBeenCalledWith("t1", "7", "a");
    expect(vi.mocked(pushToast).mock.lastCall![0]).toMatchObject({ tone: "error", title: "Couldn’t use the passkey", body: "canceled" });
  });

  it("takes the question away when the page moves on, without answering", async () => {
    items(withPasskey("a", "example.test", "QQ=="));
    await mount();
    await asksForPasskey();
    await settle();
    expect(getPrompts()).toHaveLength(1);
    await act(async () => applyBrowserEvent({ kind: "passkey_ended", tab: "t1" }));
    expect(getPrompts()).toEqual([]);
    expect(engine.answerPasskey).not.toHaveBeenCalled();
  });

  it("refuses every passkey request of a tab an agent made", async () => {
    items(withPasskey("a", "example.test", "QQ=="));
    await mount(false);
    await asksForPasskey();
    await settle();
    expect(getPrompts()).toEqual([]);
    expect(engine.answerPasskey).toHaveBeenCalledWith("t1", "7");
    expect(chaavi.listItems).not.toHaveBeenCalled();
  });

  it("refuses a request to make a passkey in a tab an agent made", async () => {
    await mount(false);
    await asksToMakePasskey();
    await settle();
    expect(getPrompts()).toEqual([]);
    expect(engine.makePasskey).toHaveBeenCalledWith("t1", "8", { to: "refuse" });
  });
});

describe("a page asking to make a passkey", () => {
  it("offers the site's logins that hold no passkey, the account's own first, and a new login; the one chosen keeps it after the owner check", async () => {
    items(login("b", "bob", "https://login.example.test"), login("a", "ada", "https://example.test"), withPasskey("c", "example.test", "Qw=="), login("d", "dan", "https://other.test"));
    await mount();
    await asksToMakePasskey();
    await settle();
    const [prompt] = getPrompts();
    expect(prompt).toMatchObject({ title: "Save a passkey for example.test in Chaavi?", body: "ada" });
    expect(prompt!.actions!.map((x) => x.label)).toEqual(["Add to Item a", "Add to Item b", "New login", "Not now"]);
    expect(prompt!.visibleMs).toBeUndefined();
    await act(async () => pressPrompt(prompt!.id, 0));
    await settle();
    expect(confirmOwner).toHaveBeenCalledWith("save a passkey for example.test");
    expect(engine.makePasskey).toHaveBeenCalledTimes(1);
    expect(engine.makePasskey).toHaveBeenCalledWith("t1", "8", { to: "item", item: "a" });
    expect(getNote()?.text).toBe("Passkey saved to Chaavi");
    expect(pushToast).not.toHaveBeenCalled();
  });

  it("keeps it on a new login named for the site when that is chosen, or when no login is there", async () => {
    items(withPasskey("c", "example.test", "Qw=="));
    await mount();
    await asksToMakePasskey();
    await settle();
    const [prompt] = getPrompts();
    expect(prompt!.actions!.map((x) => x.label)).toEqual(["New login", "Not now"]);
    await act(async () => pressPrompt(prompt!.id, 0));
    await settle();
    expect(engine.makePasskey).toHaveBeenCalledWith("t1", "8", { to: "new", name: "example.test" });
  });

  it("says why when the passkey was not kept: the page's request has failed", async () => {
    items();
    engine.makePasskey.mockRejectedValue(new Error("chaavi_outdated: the box's Chaavi cannot keep a new passkey yet; update Chaavi"));
    await mount();
    await asksToMakePasskey();
    await settle();
    await act(async () => pressPrompt(getPrompts()[0]!.id, 0));
    await settle();
    expect(vi.mocked(pushToast).mock.lastCall![0]).toMatchObject({ tone: "error", title: "Couldn’t save the passkey" });
  });

  it("refuses on Not now and when the owner check is cancelled, making nothing", async () => {
    items();
    await mount();
    await asksToMakePasskey();
    await settle();
    await act(async () => pressPrompt(getPrompts()[0]!.id, 1));
    expect(engine.makePasskey).toHaveBeenLastCalledWith("t1", "8", { to: "refuse" });

    vi.mocked(confirmOwner).mockRejectedValue(new Error("canceled"));
    await asksToMakePasskey();
    await settle();
    await act(async () => pressPrompt(getPrompts()[0]!.id, 0));
    await settle();
    expect(engine.makePasskey).toHaveBeenLastCalledWith("t1", "8", { to: "refuse" });
    expect(engine.makePasskey).not.toHaveBeenCalledWith("t1", "8", { to: "new", name: "example.test" });
  });

  it("tells the page the account has a passkey when Chaavi holds one the site excludes", async () => {
    items(withPasskey("c", "example.test", "Qw=="));
    await mount();
    await asksToMakePasskey(["Qw=="]);
    await settle();
    expect(getPrompts()).toEqual([]);
    expect(engine.makePasskey).toHaveBeenCalledWith("t1", "8", { to: "held" });
    expect(vi.mocked(pushToast).mock.calls[0]![0]).toMatchObject({ tone: "info" });
  });
});
