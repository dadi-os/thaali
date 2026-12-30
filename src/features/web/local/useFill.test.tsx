// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../shared/api", () => ({ chaavi: { listItems: vi.fn() } }));
vi.mock("../../../contexts/toasts", () => ({ pushToast: vi.fn() }));
vi.mock("../../../shared/desktop/owner", () => ({ confirmOwner: vi.fn() }));
vi.mock("../../../shared/desktop/browser", () => ({ fillLocal: vi.fn(), fillableTypes: vi.fn() }));

import { pushToast } from "../../../contexts/toasts";
import { chaavi } from "../../../shared/api";
import { CHAAVI_ITEMS_KEY } from "../../../shared/api/chaavi";
import { fillableTypes, fillLocal } from "../../../shared/desktop/browser";
import { confirmOwner } from "../../../shared/desktop/owner";
import type { ChaaviItem } from "../../../types/chaavi";
import { lastFilledOf, resetLocal } from "./store";
import { useFill, type Fill } from "./useFill";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A fixture login on a made-up site. */
const login = (id: string, uri = "https://example.test"): ChaaviItem => ({
  id,
  name: `Item ${id}`,
  folderId: null,
  favorite: false,
  hasNotes: false,
  fields: [],
  revisionDate: null,
  lastUsed: null,
  type: "login",
  login: { username: "robin", uris: [{ uri, match: "default" }], hasPassword: true, hasTotp: false, passkeys: [] },
});

let root: Root;
let client: QueryClient;
let fill: Fill;
const listed = (...items: ChaaviItem[]) => vi.mocked(chaavi.listItems).mockResolvedValue({ items });

function Harness({ url }: { url: string }) {
  fill = useFill("t1", url);
  return null;
}
const mount = async (url = "https://login.example.test/signin") => {
  const host = document.createElement("div");
  root = createRoot(host);
  await act(async () => root.render(<QueryClientProvider client={client}><Harness url={url} /></QueryClientProvider>));
};
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
const ids = () => (fill.state?.kind === "list" ? fill.state.entries.map((entry) => entry.id) : fill.state?.kind);

beforeEach(() => {
  vi.clearAllMocks();
  resetLocal();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(fillableTypes).mockResolvedValue(["login"]);
  vi.mocked(fillLocal).mockResolvedValue({ filled: ["username", "password"], skipped: [] });
  vi.mocked(confirmOwner).mockResolvedValue(undefined);
});
afterEach(() => act(() => root.unmount()));

describe("opening the fill list", () => {
  it("reads the catalog ahead, opens from what is held, and reads once more behind the list", async () => {
    listed(login("a"));
    await mount();
    await settle();
    expect(chaavi.listItems).toHaveBeenCalledOnce();
    expect(fill.state).toBeNull();
    // The box is slow to answer the second read: the list is there anyway.
    let answer: (value: { items: ChaaviItem[] }) => void = () => undefined;
    vi.mocked(chaavi.listItems).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await act(async () => fill.raise());
    await settle();
    expect(ids()).toEqual(["a"]);
    expect(fill.state).toMatchObject({ page: ["login"] });
    await act(async () => answer({ items: [login("a"), login("b")] }));
    await settle();
    expect(ids()).toEqual(["a", "b"]);
    expect(chaavi.listItems).toHaveBeenCalledTimes(2);
  });

  it("waits with a skeleton when nothing is held, and says when Chaavi is locked or not answering", async () => {
    vi.mocked(chaavi.listItems).mockRejectedValue(new Error("vault_locked: Chaavi is locked"));
    await mount();
    await settle();
    let refuse: (error: Error) => void = () => undefined;
    vi.mocked(chaavi.listItems).mockReturnValue(new Promise((_, reject) => (refuse = reject)));
    await act(async () => fill.raise());
    expect(fill.state).toEqual({ kind: "loading" });
    await act(async () => refuse(new Error("vault_locked: Chaavi is locked")));
    await settle();
    expect(fill.state).toEqual({ kind: "locked" });
    listed(login("a"));
    await act(async () => fill.unlock());
    await settle();
    expect(confirmOwner).toHaveBeenCalledOnce();
    expect(ids()).toEqual(["a"]);
    vi.mocked(chaavi.listItems).mockRejectedValue(new Error("mesh_offline"));
    await act(async () => fill.raise());
    await settle();
    expect(fill.state).toEqual({ kind: "unreachable" });
    expect(pushToast).not.toHaveBeenCalled();
  });

  it("opens without knowing the page's fields when the page does not say", async () => {
    listed(login("a"));
    vi.mocked(fillableTypes).mockRejectedValue(new Error("engine_failed"));
    await mount();
    await settle();
    await act(async () => fill.raise());
    await settle();
    expect(fill.state).toMatchObject({ kind: "list", page: [] });
  });

  it("offers nothing on a page that is not https, and drops an answer for a list put away", async () => {
    listed(login("a"));
    await mount("http://login.example.test/");
    await settle();
    await act(async () => fill.raise());
    expect(fill.state).toEqual({ kind: "insecure" });
    await act(async () => root.unmount());
    await mount();
    await settle();
    await act(async () => {
      fill.raise();
      fill.dismiss();
    });
    await settle();
    expect(fill.state).toBeNull();
  });
});

describe("filling with the item chosen", () => {
  const chosen = async (id: string) => {
    await mount();
    await settle();
    await act(async () => fill.raise());
    await settle();
    await act(async () => {
      fill.fill(id);
      fill.dismiss();
    });
    await settle();
  };

  it("fills on the site the list was shown for, says nothing when it worked, and remembers a filled login", async () => {
    listed(login("a"));
    await chosen("a");
    expect(fillLocal).toHaveBeenCalledExactlyOnceWith("t1", "a", "login.example.test");
    expect(lastFilledOf("t1")).toBe("a");
    expect(pushToast).not.toHaveBeenCalled();
    expect(client.getQueryState(CHAAVI_ITEMS_KEY)?.isInvalidated).toBe(true);
  });

  it("says so when the page had nothing to fill, and when the fill failed", async () => {
    listed(login("a"));
    vi.mocked(fillLocal).mockResolvedValue({ filled: [], skipped: [] });
    await chosen("a");
    expect(pushToast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tone: "error", title: "Nothing to fill with Item a", body: "This page has no sign-in fields." }));
    expect(lastFilledOf("t1")).toBeUndefined();
    await act(async () => root.unmount());
    vi.mocked(pushToast).mockClear();
    vi.mocked(fillLocal).mockRejectedValue(new Error("origin_changed: the page is no longer on login.example.test"));
    await chosen("a");
    expect(pushToast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tone: "error", title: "Couldn’t fill with Item a" }));
  });
});
