import { beforeEach, describe, expect, it } from "vitest";
import { getSkew, resetSkew } from "../../contexts/skew";
import { ContractError, decodeThreadPage, decodeWebTree } from "./decode";

const message = (seq: number, kind: unknown = "message") => ({ id: `m${seq}`, seq, kind, from_agent_id: null, to_agent_id: "a", content: "hi", created_at: "2026-12-18T00:00:00Z" });
const block = (entries: unknown[]) => ({ type: "work", id: "work-1", from_at: "", to_at: null, active_ms: 0, tool_calls: 0, usage: {}, running: false, failed: false, entries, in_flight: null });
const tab = (extra: Record<string, unknown> = {}) => ({ id: "t", workspace_id: "w", where: "local", state: "frozen", pinned: false, order: 0, url: "", title: "", loading: false, snapshot_version: 0, can_back: false, can_forward: false, ...extra });

beforeEach(resetSkew);

describe("decodeThreadPage", () => {
  it("passes a page of known kinds through untouched and notes no skew", () => {
    const page = { items: [{ type: "message", message: message(1, "utterance") }, block([{ ord: 0, at: "", type: "message", message: message(2, "helper_result") }, { ord: 1, at: "", type: "failure" }])], next_before: null };
    expect(decodeThreadPage(page)).toEqual(page);
    expect(getSkew()).toEqual([]);
  });

  it("shows a work entry of an unknown type as an unsupported entry and notes the skew", () => {
    const page = decodeThreadPage({ items: [block([{ ord: 4, at: "t", type: "canvas", data: 1 }])], next_before: null });
    const entries = (page.items[0] as { entries: unknown[] }).entries;
    expect(entries).toEqual([{ ord: 4, at: "t", type: "unsupported", what: 'work entry type "canvas"' }]);
    expect(getSkew()).toHaveLength(1);
  });

  it("shows an arrival of an unknown message kind as unsupported, never as speech", () => {
    const page = decodeThreadPage({ items: [block([{ ord: 0, at: "", type: "message", message: message(3, "directive") }])], next_before: null });
    expect((page.items[0] as { entries: Array<{ type: string }> }).entries[0]!.type).toBe("unsupported");
  });

  it("leaves out a top-level item or message it cannot place, and notes it", () => {
    const page = decodeThreadPage({ items: [{ type: "poll", id: "p" }, { type: "message", message: message(5, "directive") }, { type: "message", message: message(6) }], next_before: "c" });
    expect(page.items.map((item) => item.type)).toEqual(["message"]);
    expect(page.next_before).toBe("c");
    expect(getSkew().map((note) => note.detail)).toEqual(['thread item "poll"', 'message kind "directive"']);
  });

  it("throws a ContractError for a page without its envelope", () => {
    expect(() => decodeThreadPage({ messages: [] })).toThrow(ContractError);
    expect(getSkew()).toHaveLength(1);
  });
});

describe("decodeWebTree", () => {
  it("keeps a tab in an unknown state or place, marked unsupported", () => {
    const tree = decodeWebTree({ rev: 3, workspaces: [{ id: "w", name: "Home", order: 0, created_at: "", extra: 1 }], folders: [], tabs: [tab(), tab({ id: "u", state: "hibernating" }), tab({ id: "v", where: "cloud" })], favorites: [] });
    expect(tree.tabs.map((t) => [t.state, t.where])).toEqual([["frozen", "local"], ["unsupported", "local"], ["frozen", "unsupported"]]);
    expect(getSkew().map((note) => note.detail)).toEqual(['tab state "hibernating"', 'tab place "cloud"']);
  });

  it("reads a tab's kind: absent is web, known kinds are kept, others are marked unsupported", () => {
    const tree = decodeWebTree({
      rev: 4,
      workspaces: [{ id: "w", name: "Home", order: 0, created_at: "" }],
      folders: [{ id: "f-0000000a", workspace_id: "w", name: "Course", order: 0 }, { name: "no id" }],
      tabs: [tab({ id: "a" }), tab({ id: "b", kind: "terminal", where: "box", folder_id: "f-0000000a" }), tab({ id: "c", kind: "hologram" })],
    });
    expect(tree.tabs.map((t) => t.kind)).toEqual(["web", "terminal", "unsupported"]);
    expect(tree.folders.map((f) => f.id)).toEqual(["f-0000000a"]);
    expect(getSkew().map((note) => note.detail)).toEqual(["a folder without id, workspace or name", 'tab kind "hologram"']);
  });

  it("refuses a tree without its folders, which every box sends", () => {
    expect(() => decodeWebTree({ rev: 1, workspaces: [], tabs: [] })).toThrow(ContractError);
  });

  it("leaves out a workspace or tab without its identity", () => {
    const tree = decodeWebTree({ rev: 1, workspaces: [{ id: "w", name: "A" }, { name: "no id" }], folders: [], tabs: [{ url: "x" }] });
    expect(tree.workspaces).toHaveLength(1);
    expect(tree.tabs).toEqual([]);
  });

  it("throws a ContractError for a tree without its envelope", () => {
    expect(() => decodeWebTree({ tabs: [] })).toThrow(ContractError);
  });
});
