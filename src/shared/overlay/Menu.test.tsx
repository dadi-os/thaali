// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MenuSurface } from "./Menu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("MenuSurface", () => {
  it("draws a row that cannot run now disabled, which the theme dims, says why in its tooltip, and does not run it", () => {
    const run = vi.fn();
    const chosen = vi.fn();
    act(() => root.render(<MenuSurface onChosen={chosen} actions={[{ id: "back", label: "Back", icon: "back", disabledReason: "No earlier page", run }, { id: "reload", label: "Reload", icon: "retry", run: vi.fn() }]} />));
    const [back, reload] = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    expect(back!.disabled).toBe(true);
    expect(back!.classList.contains("menu-item")).toBe(true);
    expect(back!.title).toBe("No earlier page");
    expect(reload!.disabled).toBe(false);
    act(() => back!.click());
    expect(run).not.toHaveBeenCalled();
    expect(chosen).not.toHaveBeenCalled();
    // The keyboard starts on the first row that can run.
    expect(document.activeElement).toBe(reload);
  });

  it("draws a choice's count at its row's end and checks the chosen one", () => {
    act(() =>
      root.render(
        <MenuSurface
          onChosen={vi.fn()}
          actions={[
            { id: "all", label: "Everything", icon: "graph", selected: true, count: 320, run: vi.fn() },
            { id: "people", label: "People", icon: "people", count: 72, run: vi.fn() },
          ]}
        />,
      ),
    );
    const rows = [...host.querySelectorAll('[role="menuitem"]')];
    expect(rows.map((row) => row.textContent)).toEqual(["Everything320", "People72"]);
    expect(rows[0]!.hasAttribute("data-on")).toBe(true);
    expect(rows[0]!.querySelector(".menu-tick")).not.toBeNull();
    expect(rows[1]!.hasAttribute("data-on")).toBe(false);
  });

  it("asks once in the row itself before something that cannot be taken back, and lets go when another row is reached", () => {
    const run = vi.fn();
    const chosen = vi.fn();
    act(() =>
      root.render(
        <MenuSurface
          onChosen={chosen}
          actions={[
            { id: "rename", label: "Rename", icon: "pencil", run: vi.fn() },
            { id: "delete", label: "Delete workspace", icon: "trash", destructive: true, confirm: "Press again to erase it", run },
          ]}
        />,
      ),
    );
    const del = () => host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[1]!;
    act(() => del().click());
    expect(run).not.toHaveBeenCalled();
    expect(chosen).not.toHaveBeenCalled();
    expect(del().textContent).toContain("Press again to erase it");
    expect(del().hasAttribute("data-armed")).toBe(true);
    act(() => host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[0]!.dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    expect(del().hasAttribute("data-armed")).toBe(false);
    act(() => del().click());
    act(() => del().click());
    expect(chosen).toHaveBeenCalledTimes(1);
  });

  const page = (extra: Partial<Record<string, { disabledReason?: string }>> = {}) => {
    const ran: string[] = [];
    const say = (id: string) => () => void ran.push(id);
    return {
      ran,
      actions: [
        { id: "copy-address", label: "Copy address", icon: "copy" as const, run: say("copy-address") },
        "separator" as const,
        { id: "reload", label: "Reload", icon: "retry" as const, shortcut: "mod+r", quick: true, run: say("reload") },
        { id: "forward", label: "Forward", icon: "chevron" as const, shortcut: "mod+]", quick: true, ...extra.forward, run: say("forward") },
        { id: "back", label: "Back", icon: "back" as const, shortcut: "mod+[", quick: true, run: say("back") },
        "separator" as const,
        { id: "find", label: "Find in page", icon: "search" as const, shortcut: "mod+f", detail: "Looks through this page", run: say("find") },
        "separator" as const,
        { id: "delete", label: "Delete tab", icon: "trash" as const, destructive: true, quick: true, run: say("delete") },
      ],
    };
  };
  const glyphs = () => [...host.querySelectorAll<HTMLButtonElement>(".menu-glyph")];
  const words = () => [...host.querySelectorAll<HTMLButtonElement>(".menu-item")];
  const press = (key: string) => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));

  it("draws the quick actions as a strip of named glyphs in the one order, and everything else as words", async () => {
    const { actions, ran } = page();
    act(() => root.render(<MenuSurface onChosen={vi.fn()} actions={actions} />));
    // The same glyphs stand in the same order whatever order a menu lists them in; a destructive action is never a glyph.
    expect(glyphs().map((glyph) => glyph.textContent)).toEqual(["Back", "Forward", "Reload"]);
    expect(glyphs().every((glyph) => glyph.getAttribute("role") === "menuitem" && glyph.querySelector("svg") !== null)).toBe(true);
    expect(words().map((row) => row.textContent)).toEqual(["Copy address", "Find in page", "Delete tab"]);
    // The two lone rows the strip left next to each other are one group; the destructive row keeps its line.
    expect(host.querySelectorAll('[role="separator"]').length).toBe(1);
    await act(async () => glyphs()[2]!.click());
    expect(ran).toEqual(["reload"]);
  });

  it("prints no shortcut: a glyph's tooltip names it with its shortcut, a row's says what it does and its shortcut", () => {
    const { actions } = page({ forward: { disabledReason: "No later page" } });
    act(() => root.render(<MenuSurface onChosen={vi.fn()} actions={actions} />));
    expect(host.textContent).not.toMatch(/[⌘]|Ctrl/);
    expect(glyphs().map((glyph) => glyph.title)).toEqual(["Back (Ctrl+[)", "Forward (Ctrl+]) · No later page", "Reload (Ctrl+R)"]);
    expect(glyphs()[1]!.disabled).toBe(true);
    expect(words().map((row) => row.title)).toEqual(["", "Looks through this page (Ctrl+F)", ""]);
  });

  it("has no strip for fewer than two quick actions", () => {
    act(() => root.render(<MenuSurface onChosen={vi.fn()} actions={[{ id: "copy", label: "Copy", icon: "copy", quick: true, run: vi.fn() }, { id: "inspect", label: "Inspect", icon: "code", run: vi.fn() }]} />));
    expect(glyphs()).toEqual([]);
    expect(words().map((row) => row.textContent)).toEqual(["Copy", "Inspect"]);
  });

  it("moves along the strip with left and right, down into the rows and back up to the glyph it left", () => {
    const { actions } = page({ forward: { disabledReason: "No later page" } });
    act(() => root.render(<MenuSurface onChosen={vi.fn()} actions={actions} />));
    expect(document.activeElement).toBe(glyphs()[0]);
    // Right passes the glyph that cannot run, and wraps.
    press("ArrowRight");
    expect(document.activeElement).toBe(glyphs()[2]);
    press("ArrowRight");
    expect(document.activeElement).toBe(glyphs()[0]);
    press("ArrowLeft");
    expect(document.activeElement).toBe(glyphs()[2]);
    press("ArrowDown");
    expect(document.activeElement).toBe(words()[0]);
    press("ArrowDown");
    expect(document.activeElement).toBe(words()[1]);
    press("ArrowUp");
    press("ArrowUp");
    expect(document.activeElement).toBe(glyphs()[2]);
    // Up from the strip is the last row; down from the last row is the strip again.
    press("ArrowUp");
    expect(document.activeElement).toBe(words()[2]);
    press("ArrowDown");
    expect(document.activeElement).toBe(glyphs()[2]);
  });
});
