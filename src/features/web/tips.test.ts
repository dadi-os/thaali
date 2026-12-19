import { describe, expect, it } from "vitest";
import { webTree } from "../../dev/fixtures/web";
import { agentTabTip, shortAddress, tabTip, usageLines, workspaceTip } from "./tips";

const tree = webTree("normal");
const tab = (id: string) => tree.tabs.find((t) => t.id === id)!;
const workspace = (id: string) => tree.workspaces.find((w) => w.id === id)!;
const now = Date.now();

describe("tooltip content", () => {
  it("shortens an address to what is read", () => {
    expect(shortAddress("https://www.example.com/")).toBe("example.com");
    expect(shortAddress("https://canvas.example.edu/courses/201?x=1")).toBe("canvas.example.edu/courses/201?x=1");
  });

  it("names the page and its address, and says where a tab of another workspace lives", () => {
    const inbox = tab("t7");
    expect(tabTip(inbox, { now, workspace: workspace("w-personal"), shownWorkspace: "w-personal" })).toEqual(["Inbox", "mail.example.com/u/0", expect.stringMatching(/^Last used/)]);
    expect(tabTip(inbox, { now, workspace: workspace("w-personal"), shownWorkspace: "w-bio" })).toEqual(["Inbox", "mail.example.com/u/0", "In Personal", expect.stringMatching(/^Last used/)]);
  });

  it("keeps expiry and state in the tooltip and out of the row, in calm sentences", () => {
    const lab = tab("t4");
    const lines = tabTip(lab, { now, workspace: workspace("w-bio"), shownWorkspace: "w-bio" });
    expect(lines.some((line) => /^Closes in .* unless you pin it$/.test(line))).toBe(true);
    expect(tabTip(tab("t5"), { now, workspace: workspace("w-bio"), shownWorkspace: "w-bio" })).toContain("Frozen to save memory; opening it wakes it");
    expect(tabTip(tab("t1"), { now, workspace: workspace("w-bio"), shownWorkspace: "w-bio" }).some((line) => line.includes("Closes"))).toBe(false);
    expect(tabTip(tab("t10"), { now, workspace: workspace("w-scratch"), shownWorkspace: "w-scratch" }).slice(0, 2)).toEqual(["New tab", expect.stringMatching(/^Closes in/)]);
  });

  it("says what a workspace holds without a count on its row", () => {
    expect(workspaceTip(tree, workspace("w-bio"))).toEqual(["Biology 201", "6 tabs", "3 pinned"]);
    expect(workspaceTip(tree, workspace("w-scratch"))).toEqual(["Scratch", "1 tab"]);
  });

  it("says only what an agent workspace holds, with no sentence about taking over", () => {
    expect(workspaceTip(tree, workspace("w-appmgr"))).toEqual(["application-manager", "1 tab"]);
  });

  it("puts an agent tab's owner, helper, last use and expiry in its tooltip", () => {
    const working = agentTabTip(tab("t8"), { now, owner: "application-manager" });
    expect(working).toContain("application-manager’s tab");
    expect(working.some((line) => line.startsWith("Helper working: Fill in the work history"))).toBe(true);
    expect(working.some((line) => line.startsWith("Last used "))).toBe(true);
    expect(working.some((line) => line.includes("Closes"))).toBe(false);
    const idle = agentTabTip(tab("t13"), { now, owner: "finance-specialist" });
    expect(idle).toContain("No helper is working in it");
    expect(idle.some((line) => /^Closes in .* unless used$/.test(line))).toBe(true);
    expect(idle.some((line) => line.includes("pin it"))).toBe(false);
  });
});

describe("usage lines", () => {
  const base = tab("t4");
  it("says only what the tab holds", () => {
    expect(usageLines({ ...base, where: "box", last_used_at: new Date(now - 20 * 60_000).toISOString() }, now)).toEqual(["Last used 20 min ago"]);
    expect(usageLines({ ...base, last_used_at: "" }, now)).not.toContain(expect.stringMatching(/Last used/));
  });
  it("adds a local page's opening, sound and history", () => {
    const local = { ...base, where: "local" as const, last_used_at: new Date(now - 60_000).toISOString(), last_opened_at: new Date(now - 2 * 3_600_000).toISOString(), audio: "playing" as const, history_len: 4 };
    expect(usageLines(local, now)).toEqual(["Last used 1 min ago", "Opened 2 h ago", "Playing sound", "4 pages in its history"]);
  });
});
