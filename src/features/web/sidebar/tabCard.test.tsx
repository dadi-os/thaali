// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { agentTab, fixtureTab } from "../../../dev/fixtures/web";
import { HOUR, MIN, ago } from "../../../dev/fixtures/time";
import { tabCard } from "./tips";

vi.mock("../../../shared/api", () => ({ nas: { web: { faviconUrl: () => "" } } }));

import { TabCard } from "./tabCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse("2026-12-23T12:00:00Z");
const draw = (extra: Record<string, unknown>) => {
  const tab = { ...fixtureTab("t", "w", 0, true, "Page", "https://a.example/deep"), pinned_url: "https://docs.example.com/home", where: "box", ...extra } as ReturnType<typeof fixtureTab>;
  const host = document.createElement("div");
  act(() => createRoot(host).render(<TabCard tab={tab} card={tabCard(tab, { now: NOW })} />));
  return host;
};
const rows = (host: HTMLElement) => [...host.querySelectorAll(".tab-card-line")].map((el) => `${el.querySelector(".tab-card-label")?.textContent}: ${el.querySelector(".tab-card-value")?.textContent}`);

describe("a tab's card", () => {
  it("draws the header and exactly the model's lines, as plain text with no icon, bar or box", () => {
    const card = draw({ last_used_at: new Date(NOW - 5 * MIN).toISOString() });
    expect(card.querySelector(".tab-card-name")?.textContent).toBe("a.example");
    expect(card.querySelector(".tab-card-host")?.textContent).toBe("a.example/deep");
    expect(rows(card)).toEqual(["Page: Page", "State: Loaded", "Pinned: Stays open", "Home: docs.example.com/home", "Last used: 5 min ago"]);
    expect(card.querySelectorAll(".tab-card-line svg, [role=meter]")).toHaveLength(0);
  });

  it("says Last opened for a local tab", () => {
    const local = draw({ where: "local", last_opened_at: new Date(NOW - 5 * MIN).toISOString() });
    expect(rows(local).pop()).toBe("Last opened: 5 min ago");
  });

  it("words a temporary tab's and an agent's countdown", () => {
    expect(rows(draw({ pinned: false, pinned_url: undefined, created_by: "user", expires_at: new Date(NOW + 18 * HOUR).toISOString() }))).toContain("Deletes: in 18 h");
    expect(rows(draw({ pinned: false, pinned_url: undefined, ...agentTab(0, "finance"), driving: undefined, expires_at: new Date(NOW + 90 * MIN).toISOString() }))).toContain("Deletes: in 1 h 30 min");
    expect(ago(0)).toBeDefined();
  });
});
