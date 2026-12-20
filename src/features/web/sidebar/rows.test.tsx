// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { fixtureTab } from "../../../dev/fixtures/web";
import type { RowDrag } from "./rows";

vi.mock("../../../shared/api", () => ({ nas: { web: { faviconUrl: () => "" } } }));

import { TabRow } from "./rows";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const css = readFileSync(join(__dirname, "../../../shared/theme/web.css"), "utf8");
const rule = (selector: string) => new RegExp(`${selector.replace(/[.[\]]/g, "\\$&")}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";

describe("tab row close and delete", () => {
  const render = (state: "live" | "frozen", onClose = vi.fn(), onDelete = vi.fn()) => {
    const tab = { ...fixtureTab("t", "w", 0, false, "Page", "https://a.example/"), state, favicon_url: "icons/a.png" };
    const drag = { wasDragged: () => false, markOf: () => ({}) } as unknown as RowDrag;
    const host = document.createElement("div");
    document.body.append(host);
    act(() => createRoot(host).render(<TabRow tab={tab} tip={[]} actions={() => []} drag={drag} onClose={onClose} onDelete={onDelete} onHome={() => undefined} onNudge={() => undefined} />));
    return { button: host.querySelector<HTMLButtonElement>(".web-close")!, morph: host.querySelector(".web-morph")!, mark: host.querySelector(".web-mark")!, host };
  };

  it("closes a loaded tab with a minus, and shows its icon in full colour", () => {
    const onClose = vi.fn();
    const onDelete = vi.fn();
    const { button, morph, mark } = render("live", onClose, onDelete);
    expect(button.getAttribute("aria-label")).toBe("Close Page");
    expect(morph.hasAttribute("data-x")).toBe(false);
    expect(mark.hasAttribute("data-unloaded")).toBe(false);
    const img = mark.querySelector("img")!;
    expect(mark.querySelector(".web-mark-ph")).not.toBeNull();
    act(() => void img.dispatchEvent(new Event("load")));
    // Once the icon is loaded the letter tile is gone, not underneath it.
    expect(mark.querySelector(".web-mark-ph")).toBeNull();
    expect(mark.querySelector("img[data-ready]")).not.toBeNull();
    act(() => button.click());
    expect(onClose).toHaveBeenCalledOnce();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("deletes an unloaded tab with an X", () => {
    const onClose = vi.fn();
    const onDelete = vi.fn();
    const { button, morph, mark } = render("frozen", onClose, onDelete);
    expect(button.getAttribute("aria-label")).toBe("Delete Page");
    expect(morph.hasAttribute("data-x")).toBe(true);
    expect(mark.hasAttribute("data-unloaded")).toBe(true);
    // The box holds an icon for it, but an unloaded tab shows only the neutral letter.
    expect(mark.querySelector("img")).toBeNull();
    expect(mark.textContent).toBe("A");
    act(() => button.click());
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("turns two overlapping bars into an X with the fast token and nothing else", () => {
    const morph = rule(".web-morph[data-x] i:first-child");
    expect(morph).toMatch(/rotate\(45deg\)/);
    expect(rule(".web-morph[data-x] i:last-child")).toMatch(/rotate\(-45deg\)/);
    expect(rule(".web-morph i")).toMatch(/transition:\s*transform var\(--fast\)/);
  });
});

describe("tab row truncation", () => {
  it("keeps the title a flexible one-line ellipsis cell and the close control out of it", () => {
    const title = rule(".web-title");
    expect(title).toMatch(/min-width:\s*0/);
    expect(title).toMatch(/flex:\s*1/);
    expect(title).toMatch(/white-space:\s*nowrap/);
    expect(title).toMatch(/text-overflow:\s*ellipsis/);
    const close = rule(".web-row .web-close");
    expect(close).not.toMatch(/position:\s*absolute/);
    expect(close).toMatch(/flex:\s*none/);
  });

  it("draws the title, the away dot and the close control as separate cells in a long, pinned, right-to-left case", () => {
    const tab = { ...fixtureTab("t", "w", 0, true, "عنوان طويل جدا ".repeat(8), "https://a.example/deep"), pinned_url: "https://a.example/", loading: true };
    const drag = { wasDragged: () => false, markOf: () => ({}) } as unknown as RowDrag;
    const host = document.createElement("div");
    document.body.append(host);
    act(() => createRoot(host).render(<TabRow tab={tab} tip={[]} actions={() => []} drag={drag} onClose={() => undefined} onDelete={() => undefined} onHome={() => undefined} onNudge={() => undefined} />));
    const row = host.querySelector(".web-row")!;
    const cells = [...row.children].map((el) => el.className);
    expect(row.querySelector(".web-title")?.getAttribute("dir")).toBe("auto");
    expect(cells.some((c) => String(c).includes("web-away"))).toBe(true);
    expect(row.querySelector(".web-close")?.parentElement).toBe(row);
    expect(row.querySelector(".web-title")?.contains(row.querySelector(".web-close"))).toBe(false);
  });
});
