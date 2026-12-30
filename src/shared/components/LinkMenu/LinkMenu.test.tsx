// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LinkMenu, type LinkMenuState, type LinkRow } from ".";

MotionGlobalConfig.skipAnimations = true;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
  vi.restoreAllMocks();
});

const row = (label: string): LinkRow => ({ key: `agent:${label}`, group: "Agents", label, detail: "", at: [0], mark: { kind: "agent" }, enter: `Mention ${label}`, take: { link: `[${label}](agent://${label})` } });

function menu(rows: LinkRow[], more: Partial<LinkMenuState> = {}): LinkMenuState {
  return {
    open: true,
    id: "links",
    model: { rows, active: 0, fresh: [], none: null, enter: rows[0]?.enter ?? null, hints: { complete: false, beside: false }, status: null, pending: false },
    setActive: vi.fn(),
    pick: vi.fn(),
    onNearEnd: vi.fn(),
    insert: vi.fn(),
    field: { onSelect: vi.fn(), role: "combobox", "aria-expanded": true, "aria-controls": "links", "aria-activedescendant": undefined },
    onKeyDown: () => false,
    ...more,
  };
}

describe("LinkMenu", () => {
  it("keeps drawing as the list narrows", () => {
    act(() => root.render(<LinkMenu menu={menu([row("application-manager"), row("finance-specialist")])} />));
    act(() => root.render(<LinkMenu menu={menu([row("application-manager")])} />));
    expect([...host.querySelectorAll("[role=option]")].map((one) => one.textContent)).toEqual(["application-manager"]);
    expect(host.querySelector("[role=listbox]")!.getAttribute("aria-label")).toBe("Link to");
    expect(host.querySelector(".cmd-foot")!.textContent).toContain("Mention application-manager");
  });

  it("is drawn above the composer, and is out of the way of assistive tech while closed", () => {
    act(() => root.render(<LinkMenu menu={menu([row("application-manager")], { open: false })} />));
    const sheet = host.querySelector(".cmd-sheet")!;
    expect(sheet.hasAttribute("data-up")).toBe(true);
    expect(sheet.hasAttribute("data-open")).toBe(false);
    expect(sheet.getAttribute("aria-hidden")).toBe("true");
  });

  it("chooses the row that is clicked", () => {
    const pick = vi.fn();
    act(() => root.render(<LinkMenu menu={menu([row("application-manager"), row("finance-specialist")], { pick })} />));
    act(() => (host.querySelectorAll("[role=option]")[1] as HTMLElement).click());
    expect(pick).toHaveBeenCalledWith(1);
  });
});
