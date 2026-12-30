// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../shared/api", () => ({ chaavi: { listItems: vi.fn() } }));
vi.mock("../../../contexts/toasts", () => ({ pushToast: vi.fn() }));
vi.mock("../../../shared/desktop/owner", () => ({ confirmOwner: vi.fn() }));
vi.mock("../../../shared/desktop/browser", async (original) => ({ ...(await original<typeof import("../../../shared/desktop/browser")>()), fillLocal: vi.fn() }));

import { getNote } from "../../../contexts/note";
import { getPrompts, pressPrompt, resetPrompts } from "../../../contexts/prompts";
import { pushToast } from "../../../contexts/toasts";
import { chaavi } from "../../../shared/api";
import { fillLocal, setBrowserEngine, type BrowserEngine } from "../../../shared/desktop/browser";
import { confirmOwner } from "../../../shared/desktop/owner";
import type { ChaaviItem } from "../../../types/chaavi";
import { applyBrowserEvent, lastFilledOf, localVersion, noteFilled, offerOf, resetLocal, subscribeLocal } from "./store";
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

const engine = { loginMatches: vi.fn(), saveLogin: vi.fn(), dropLogin: vi.fn(), answerPasskey: vi.fn() };

/** A fixture login holding a passkey for a made-up site. */
const withPasskey = (id: string, rpId: string, credentialId: string): ChaaviItem => {
  const item = login(id, "ada");
  return item.type === "login" ? { ...item, login: { ...item.login, passkeys: [{ credentialId, rpId, userName: `${id}@example.test`, creationDate: null }] } } : item;
};
const asksForPasskey = (allow: string[] = []) => act(async () => applyBrowserEvent({ kind: "passkey", tab: "t1", op: "get", rp_id: "example.test", allow, request: "7" }));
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
  vi.mocked(confirmOwner).mockResolvedValue(undefined);
  engine.saveLogin.mockResolvedValue(undefined);
  engine.loginMatches.mockResolvedValue(null);
  vi.mocked(fillLocal).mockResolvedValue({ filled: ["username", "password"], skipped: [] });
  setBrowserEngine(engine as unknown as BrowserEngine);
});
afterEach(() => act(() => root.unmount()));

describe("filling a sign-in form by itself", () => {
  it("fills the one login for the site into the form the page shows, once", async () => {
    items(login("a", "ada"), login("b", "bob", "https://other.test"));
    await mount();
    await act(async () => applyBrowserEvent({ kind: "login_form", tab: "t1", form: "login" }));
    await settle();
    expect(fillLocal).toHaveBeenCalledExactlyOnceWith("t1", "a", "login", "login.example.test", true);
    expect(lastFilledOf("t1")).toBe("a");
    await act(async () => applyBrowserEvent({ kind: "login_form", tab: "t1", form: "login" }));
    await settle();
    expect(fillLocal).toHaveBeenCalledOnce();
    // The page navigated (no form first), and shows the form again: it is filled again.
    await act(async () => applyBrowserEvent({ kind: "login_form", tab: "t1", form: "" }));
    await act(async () => applyBrowserEvent({ kind: "login_form", tab: "t1", form: "login" }));
    await settle();
    expect(fillLocal).toHaveBeenCalledTimes(2);
  });

  it("fills nothing with several logins for the site, a sign-up form, a locked vault or an agent's tab", async () => {
    items(login("a", "ada"), login("b", "bob"));
    await mount();
    await act(async () => applyBrowserEvent({ kind: "login_form", tab: "t1", form: "login" }));
    await act(async () => applyBrowserEvent({ kind: "login_form", tab: "t1", form: "new" }));
    await settle();
    vi.mocked(chaavi.listItems).mockRejectedValue(new Error("vault_locked: Chaavi is locked"));
    await act(async () => applyBrowserEvent({ kind: "login_form", tab: "t1", form: "username" }));
    await settle();
    expect(fillLocal).not.toHaveBeenCalled();
    expect(pushToast).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    items(login("a", "ada"));
    await mount(false);
    await act(async () => applyBrowserEvent({ kind: "login_form", tab: "t1", form: "login" }));
    await settle();
    expect(fillLocal).not.toHaveBeenCalled();
  });
});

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

  it("says Chaavi cannot save one when the page asks to make a passkey", async () => {
    await mount();
    await act(async () => applyBrowserEvent({ kind: "passkey", tab: "t1", op: "create", rp_id: "example.test", allow: [], request: "" }));
    expect(getPrompts()).toEqual([]);
    expect(engine.answerPasskey).not.toHaveBeenCalled();
    expect(vi.mocked(pushToast).mock.calls[0]![0]).toMatchObject({ tone: "info", title: "Chaavi can’t save a new passkey yet" });
  });
});
