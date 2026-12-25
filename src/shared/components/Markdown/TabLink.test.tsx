// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getOpenTab, setOpenTab } from "../../../contexts/webTab";

const nas = vi.hoisted(() => ({ web: { tree: vi.fn(), faviconUrl: (path: string) => `https://box${path}` } }));
vi.mock("../../api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../api")>()), nas }));
vi.mock("../../hooks/useConnection", () => ({ useConnection: () => ({ state: "connected" }) }));

import { MarkdownBody } from ".";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  setOpenTab(null);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function render(content: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MarkdownBody content={content} />
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

const tab = { id: "tab_1", where: "box", state: "live", url: "https://site.example/check", favicon_url: "/web/tabs/tab_1/favicon?v=1" };

describe("a tab link in Markdown", () => {
  it("is a button with the favicon, never an anchor, and a press opens that tab", async () => {
    nas.web.tree.mockResolvedValue({ rev: 1, workspaces: [], tabs: [tab] });
    await render("Please finish the check: [Verify](tab://tab_1)");
    expect(host.querySelector('a[href^="tab:"]')).toBeNull();
    const link = [...host.querySelectorAll("button")].find((button) => button.textContent?.includes("Verify"))!;
    expect(link.querySelector("img")?.getAttribute("src")).toBe("https://box/web/tabs/tab_1/favicon?v=1");
    await act(async () => {
      link.click();
    });
    expect(getOpenTab()).toBe("tab_1");
  });

  it("shows Tab closed, and does nothing on a press, when the tree no longer holds the tab", async () => {
    nas.web.tree.mockResolvedValue({ rev: 2, workspaces: [], tabs: [] });
    await render("[Verify](tab://tab_1)");
    const link = host.querySelector("button")!;
    expect(link.textContent).toContain("Tab closed");
    await act(async () => {
      link.click();
    });
    expect(getOpenTab()).toBeNull();
  });

  it("opens a tab of any kind: a local file tab and a terminal are not closed, and show their own glyph", async () => {
    nas.web.tree.mockResolvedValue({ rev: 1, workspaces: [], tabs: [{ id: "f1", where: "local", kind: "file", state: "frozen", url: "", path: "file:///var/home/ankur/a/" }, { id: "t1", where: "box", kind: "terminal", state: "live", url: "" }] });
    await render("[Folder](tab://f1) and [Shell](tab://t1)");
    const [folder, shell] = [...host.querySelectorAll("button")];
    expect(host.textContent).not.toContain("Tab closed");
    expect(folder!.querySelector(".chat-link__glyph")).not.toBeNull();
    await act(async () => shell!.click());
    expect(getOpenTab()).toBe("t1");
  });

  it("reaches no verdict before the tree is known", async () => {
    nas.web.tree.mockReturnValue(new Promise(() => {}));
    await render("[Verify](tab://tab_1)");
    expect(host.textContent).not.toContain("Tab closed");
  });
});
