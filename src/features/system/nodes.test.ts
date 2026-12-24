import { describe, expect, it } from "vitest";
import type { NasNode } from "../../shared/api/nas";
import { nodeTitle, nodeTrail, orderNodes } from "./SystemTile";

const NOW = Date.parse("2026-12-24T12:00:00Z");
const node = (node_name: string, over: Partial<NasNode> = {}): NasNode => ({ node_name, online: false, pending: false, last_seen: null, ip_addresses: [], ...over });
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe("orderNodes", () => {
  it("lists online first with the box leading, then the waiting, then the offline by latest sighting", () => {
    const nodes = [
      node("old", { last_seen: ago(5 * 86_400_000) }),
      node("zed", { online: true }),
      node("ipad", { pending: true }),
      node("recent", { last_seen: ago(3_600_000) }),
      node("box", { online: true, self: true }),
      node("abe", { online: true }),
      node("never"),
    ];
    expect(orderNodes(nodes).map((n) => n.node_name)).toEqual(["box", "abe", "zed", "ipad", "recent", "old", "never"]);
  });

  it("does not change the list it is given", () => {
    const nodes = [node("b"), node("a", { online: true })];
    orderNodes(nodes);
    expect(nodes.map((n) => n.node_name)).toEqual(["b", "a"]);
  });
});

describe("nodeTrail", () => {
  it("says the system while online (nothing when Nas sent none), Waiting while pending, and when an offline node was seen", () => {
    expect(nodeTrail(node("a", { online: true, os: "macOS" }), NOW)).toBe("macOS");
    expect(nodeTrail(node("a", { online: true }), NOW)).toBe("");
    expect(nodeTrail(node("a", { pending: true }), NOW)).toBe("Waiting");
    expect(nodeTrail(node("a", { last_seen: ago(3 * 3_600_000) }), NOW)).toBe("3h ago");
    expect(nodeTrail(node("a"), NOW)).toBe("Offline");
  });
});

describe("nodeTitle", () => {
  it("lists only what Nas sent", () => {
    expect(nodeTitle(node("phone", { last_seen: ago(3 * 3_600_000), ip_addresses: ["100.64.0.5"] }), NOW)).toBe("phone · Offline · Last seen 3h ago · 100.64.0.5");
    expect(nodeTitle(node("os", { online: true, self: true, os: "linux", version: "1.80.2", relay: null, tags: ["tag:box"], ip_addresses: ["100.64.0.1"] }), NOW)).toBe("os · the box · Online · linux · v1.80.2 · Direct · tag:box · 100.64.0.1");
    expect(nodeTitle(node("p", { online: true, relay: "nyc" }), NOW)).toBe("p · Online · Relayed via nyc");
  });
});
