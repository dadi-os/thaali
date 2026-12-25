// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LinkMenu, type LinkMenuState } from ".";
import type { LinkCandidate } from "./candidates";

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

const candidate = (label: string): LinkCandidate & { group: string } => ({ key: `agent:${label}`, group: "Agents", label, detail: "", at: [0], markdown: `[${label}](agent:${label})`, mark: { kind: "agent" }, open: { kind: "agent", id: label } });

function menu(query: string, items: Array<LinkCandidate & { group: string }>): LinkMenuState {
  return {
    open: true,
    query,
    items,
    nav: { active: 0, setActive: vi.fn(), onKeyDown: vi.fn() },
    note: null,
    pick: vi.fn(),
    onNearEnd: vi.fn(),
    insert: vi.fn(),
    field: { onSelect: vi.fn(), role: "combobox", "aria-expanded": true, "aria-controls": "link-menu-list", "aria-activedescendant": undefined },
    onKeyDown: () => false,
  };
}

describe("LinkMenu", () => {
  it("keeps drawing as the list narrows where scrollIntoView returns a promise, as Chromium 156 (CEF) does", () => {
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => Promise.resolve() as unknown as void);
    act(() => root.render(<LinkMenu menu={menu("", [candidate("application-manager"), candidate("finance-specialist")])} />));
    act(() => root.render(<LinkMenu menu={menu("a", [candidate("application-manager")])} />));
    act(() => root.render(<LinkMenu menu={menu("ap", [candidate("application-manager")])} />));
    expect([...host.querySelectorAll("[role=option]")].map((row) => row.textContent)).toEqual(["application-manager"]);
  });
});
