// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../shared/api", () => ({ chaavi: { listItems: vi.fn() } }));
vi.mock("../../../contexts/toasts", () => ({ pushToast: vi.fn() }));
vi.mock("../../../shared/desktop/browser", async (original) => ({ ...(await original<typeof import("../../../shared/desktop/browser")>()), fillLocal: vi.fn() }));

import { getNote } from "../../../contexts/note";
import { getPrompts, pressPrompt, resetPrompts } from "../../../contexts/prompts";
import { pushToast } from "../../../contexts/toasts";
import { chaavi } from "../../../shared/api";
import { fillLocal, setBrowserEngine, type BrowserEngine } from "../../../shared/desktop/browser";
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

const engine = { loginMatches: vi.fn(), saveLogin: vi.fn(), dropLogin: vi.fn() };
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
