// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { agentTab, fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import { HOUR, MIN, ago } from "../../../dev/fixtures/time";
import { tabCard } from "../tips";

vi.mock("../../../shared/api", () => ({ nas: { web: { faviconUrl: () => "" } } }));

import { TabCard } from "./tabCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse("2026-12-23T12:00:00Z");
const draw = (extra: Record<string, unknown>, shown = "w") => {
  const tab = { ...fixtureTab("t", "w", 0, true, "Page", "https://a.example/deep"), pinned_url: "https://docs.example.com/home", ...extra } as ReturnType<typeof fixtureTab>;
  const host = document.createElement("div");
  act(() => createRoot(host).render(<TabCard tab={tab} card={tabCard(tab, { now: NOW, workspace: fixtureWorkspace("w", "School", 0), shownWorkspace: shown })} />));
  return host;
};

describe("a tab's card", () => {
  it("says where a pinned tab that has left its page belongs in one quiet line: no block, no icon, no button text", () => {
    const card = draw({});
    const lines = [...card.querySelectorAll(".tab-card-hint")].map((el) => el.textContent);
    expect(lines).toEqual(["Pinned to docs.example.com/home"]);
    expect(card.querySelector(".tab-card-away")).toBeNull();
    expect(card.textContent).not.toMatch(/double-click|return/i);
    expect(card.querySelector(".tab-card-hint svg")).toBeNull();
  });

  it("says nothing of a pin for a tab at its pin", () => {
    expect(draw({ url: "https://docs.example.com/home" }).querySelector(".tab-card-hint")).toBeNull();
  });

  it("says Last used, not Last opened, when only the box knows when the tab was used", () => {
    const card = draw({ where: "box" });
    expect(card.querySelector("[aria-label='Last used']")).not.toBeNull();
    expect(card.querySelector("[aria-label='Last opened']")).toBeNull();
    const local = draw({ where: "local", last_opened_at: new Date(NOW - 5 * MIN).toISOString() });
    expect(local.querySelector("[aria-label='Last opened'] .tab-card-value")?.textContent).toBe("5 min ago");
  });

  it("drains the countdown bar by how much of the keep is left and words the time the way the ago words do", () => {
    const temporary = draw({ pinned: false, pinned_url: undefined, created_by: "user", expires_at: new Date(NOW + 18 * HOUR).toISOString() });
    expect(temporary.querySelector("[role=meter][aria-label='Time left']")?.getAttribute("aria-valuenow")).toBe("50");
    expect(temporary.querySelector("[aria-label^='Closes 36 hours'] .tab-card-value")?.textContent).toBe("18 h");
    const agent = draw({ pinned: false, pinned_url: undefined, ...agentTab(0, "finance"), expires_at: new Date(NOW + 90 * MIN).toISOString() });
    expect(agent.querySelector("[aria-label^='Closes an hour'] .tab-card-value")?.textContent).toBe("1 h 30 min");
    expect(ago(0)).toBeDefined();
  });

  it("has no usage rows until the engine reports per-page data, and shows none for a pinned tab's countdown", () => {
    const card = draw({});
    expect(card.querySelector("[aria-label='Memory'], [aria-label='Processor']")).toBeNull();
    expect(card.querySelector("[aria-label^='Pinned']")).not.toBeNull();
    expect(card.querySelector("[aria-label^='Closes']")).toBeNull();
  });
});
