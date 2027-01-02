// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { fixtureTab } from "../../../dev/fixtures/web";

vi.mock("../../../shared/api", () => ({ nas: { web: { faviconUrl: () => "" } } }));

import { TabMark, TabRow } from "./rows";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const css = readFileSync(join(__dirname, "../../../shared/theme/web.css"), "utf8");
const rule = (selector: string) => new RegExp(`${selector.replace(/[.[\]]/g, "\\$&")}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";

describe("tab row close and delete", () => {
  const render = (state: "live" | "frozen", onClose = vi.fn(), onDelete = vi.fn(), deleteAsks?: string) => {
    const tab = { ...fixtureTab("t", "w", 0, false, "Page", "https://a.example/"), state, favicon_url: "icons/a.png" };
    const host = document.createElement("div");
    document.body.append(host);
    act(() => createRoot(host).render(<TabRow tab={tab} tip={[]} actions={() => []} onClose={onClose} onDelete={onDelete} deleteAsks={deleteAsks} onHome={() => undefined} onNudge={() => undefined} />));
    return { button: host.querySelector<HTMLButtonElement>(".web-close")!, morph: host.querySelector(".web-morph")!, mark: host.querySelector(".web-mark")!, host };
  };

  it("closes a loaded tab with a minus, and shows its icon in full colour", () => {
    const onClose = vi.fn();
    const onDelete = vi.fn();
    const { button, morph, mark } = render("live", onClose, onDelete);
    expect(button.getAttribute("aria-label")).toBe("Unload a.example");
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

  it("asks in the row before a delete that cannot be taken back; Escape lets go", () => {
    const onDelete = vi.fn();
    const { button, host } = render("frozen", vi.fn(), onDelete, "Press again to delete");
    const row = host.querySelector<HTMLElement>("[role=listitem]")!;
    act(() => button.click());
    expect(onDelete).not.toHaveBeenCalled();
    expect(row.hasAttribute("data-armed")).toBe(true);
    expect(row.textContent).toContain("Press again to delete");
    act(() => void row.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(row.hasAttribute("data-armed")).toBe(false);
    act(() => button.click());
    act(() => button.click());
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it("asks in the row before a close that cancels what a shell is running, and closes on the second press", () => {
    const onClose = vi.fn();
    const tab = fixtureTab("t-shell", "w", 0, false, "npm", "", { kind: "terminal", terminal: { alive: true, busy: true, cwd: "/var/home/ankur", command: "npm run dev" } });
    const host = document.createElement("div");
    document.body.append(host);
    act(() => createRoot(host).render(<TabRow tab={tab} tip={[]} actions={() => []} onClose={onClose} onDelete={() => undefined} closeAsks="Press again to unload" onHome={() => undefined} onNudge={() => undefined} />));
    const button = host.querySelector<HTMLButtonElement>(".web-close")!;
    const row = host.querySelector<HTMLElement>("[role=listitem]")!;
    act(() => button.click());
    expect(onClose).not.toHaveBeenCalled();
    expect(row.hasAttribute("data-armed")).toBe(true);
    expect(row.textContent).toContain("Press again to unload");
    act(() => button.click());
    expect(onClose).toHaveBeenCalledOnce();
    expect(row.hasAttribute("data-armed")).toBe(false);
  });

  it("deletes an unloaded tab with an X", () => {
    const onClose = vi.fn();
    const onDelete = vi.fn();
    const { button, morph, mark } = render("frozen", onClose, onDelete);
    expect(button.getAttribute("aria-label")).toBe("Delete a.example");
    expect(morph.hasAttribute("data-x")).toBe(true);
    expect(mark.hasAttribute("data-unloaded")).toBe(true);
    // The box holds an icon for it, but an unloaded tab shows only its kind's glyph.
    expect(mark.querySelector("img")).toBeNull();
    expect(mark.querySelectorAll("svg")).toHaveLength(1);
    expect(mark.textContent).toBe("");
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

  it("draws the title and the close control as separate cells in a long, pinned, right-to-left case", () => {
    const tab = { ...fixtureTab("t", "w", 0, true, "عنوان طويل جدا ".repeat(8), "https://a.example/deep"), pinned_url: "https://a.example/", loading: true };
    const host = document.createElement("div");
    document.body.append(host);
    act(() => createRoot(host).render(<TabRow tab={tab} tip={[]} actions={() => []} onClose={() => undefined} onDelete={() => undefined} onHome={() => undefined} onNudge={() => undefined} />));
    const row = host.querySelector(".web-row")!;
    expect(row.querySelector(".web-title")?.getAttribute("dir")).toBe("auto");
    expect(row.querySelector(".web-close")?.parentElement).toBe(row);
    expect(row.querySelector(".web-title")?.contains(row.querySelector(".web-close"))).toBe(false);
  });
});

describe("tab row states", () => {
  const render = (extra: Record<string, unknown>, onHome = vi.fn()) => {
    const tab = { ...fixtureTab("t", "w", 0, true, "Page", "https://a.example/deep"), pinned_url: "https://a.example/", state: "live", ...extra } as ReturnType<typeof fixtureTab>;
    const host = document.createElement("div");
    document.body.append(host);
    act(() => createRoot(host).render(<TabRow tab={tab} tip={null} actions={() => []} onClose={() => undefined} onDelete={() => undefined} onHome={onHome} onNudge={() => undefined} />));
    return { row: host.querySelector<HTMLElement>(".web-row")!, host, onHome };
  };

  it("shows the loaded dot only for a loaded tab, and its gap with it", () => {
    expect(render({}).row.querySelector(".web-live")).not.toBeNull();
    expect(render({}).row.querySelector(".web-live-gap")).not.toBeNull();
    expect(render({ state: "frozen" }).row.querySelector(".web-live")).toBeNull();
  });

  it("rests the dot at the far right and slides it left, with the gap opening, on hover or focus", () => {
    expect(rule(".web-live")).toMatch(/inset-inline-end:\s*13px/);
    expect(rule(".web-live")).toMatch(/transition:\s*inset-inline-end var\(--fast\)/);
    expect(css).toMatch(/\.web-row:hover \.web-live,\s*\.web-row:is\(:focus-visible, :has\(:focus-visible\)\) \.web-live\s*\{[^}]*inset-inline-end:\s*39px/);
    expect(css).toMatch(/\.web-row:hover \.web-live-gap,\s*\.web-row:is\(:focus-visible, :has\(:focus-visible\)\) \.web-live-gap\s*\{[^}]*width:\s*10px/);
  });

  it("colours only the unloaded tab's X as danger", () => {
    expect(render({ state: "frozen" }).row.querySelector(".web-close")?.hasAttribute("data-danger")).toBe(true);
    expect(render({}).row.querySelector(".web-close")?.hasAttribute("data-danger")).toBe(false);
    expect(rule(".web-row .web-close[data-danger]")).toMatch(/color:\s*var\(--error\)/);
  });

  it("returns a pinned tab to its pin on double-click, wherever the pointer lands, but not from its buttons", () => {
    const { row, onHome } = render({});
    // Nothing on the row says it is away: no glyph, no badge; the double-click is unadvertised.
    expect(row.querySelector(".web-away")).toBeNull();
    expect(row.querySelectorAll("svg").length).toBe(row.querySelectorAll(".web-mark svg").length);
    expect(row.getAttribute("data-away")).toBe("");
    act(() => void row.querySelector(".web-title")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(onHome).toHaveBeenCalledOnce();
    act(() => void row.querySelector(".web-close")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(onHome).toHaveBeenCalledOnce();
  });

  it("marks a pinned tab at its pin as not away", () => {
    expect(render({ url: "https://a.example/" }).row.hasAttribute("data-away")).toBe(false);
  });
});

describe("tooltip surface", () => {
  it("is a solid token, so nothing under a tooltip or its card shows through", () => {
    const primitives = readFileSync(join(__dirname, "../../../shared/theme/primitives.css"), "utf8");
    const body = /\.tooltip-bubble\s*\{([^}]*)\}/.exec(primitives)?.[1] ?? "";
    expect(body).toMatch(/background:\s*var\(--bone-raised\);/);
    expect(body.replace(/border:[^;]*;|box-shadow:[^;]*;/g, "")).not.toMatch(/transparent|rgba|backdrop-filter|opacity/);
    expect(css).not.toMatch(/tab-card-away|web-away/);
  });
});

describe("tab mark and the theme", () => {
  it("draws the page icon again when the color scheme flips", () => {
    const listeners = new Set<() => void>();
    let dark = false;
    vi.stubGlobal("matchMedia", () => ({
      get matches() {
        return dark;
      },
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    }));
    const tab = { ...fixtureTab("t", "w", 0, false, "Page", "https://a.example/"), state: "live" as const, favicon_url: "icons/a.png" };
    const host = document.createElement("div");
    document.body.append(host);
    act(() => createRoot(host).render(<TabMark tab={tab} />));
    const before = host.querySelector("img")!;
    dark = true;
    act(() => listeners.forEach((listener) => listener()));
    const after = host.querySelector("img")!;
    expect(after).not.toBe(before);
    expect(before.isConnected).toBe(false);
    vi.unstubAllGlobals();
  });
});
