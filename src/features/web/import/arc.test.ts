import { describe, expect, it } from "vitest";
import { parseArc, summary } from "./arc";

const tab = (id: string, url: string, title: string, parent: string) => ({ id, title, parentID: parent, childrenIds: [], data: { tab: { savedURL: url, savedTitle: title } } });
const sample = {
  sidebar: {
    containers: [
      { global: {} },
      {
        spaces: ["S1", { id: "S1", title: "College", containerIDs: ["unpinned", "U", "pinned", "P"] }],
        topAppsContainerIDs: [{ default: true }, "F"],
        items: [
          { id: "P", childrenIds: ["folder", "t1"], data: { itemContainer: {} } },
          { id: "folder", title: "CSE", childrenIds: ["t2"], data: { list: {} } },
          tab("t1", "https://a.example/", "A", "P"),
          tab("t2", "https://b.example/", "B", "folder"),
          { id: "U", childrenIds: ["t3", "t4"], data: { itemContainer: {} } },
          tab("t3", "https://c.example/", "C", "U"),
          tab("t4", "file:///etc/hosts", "local file", "U"),
          { id: "F", childrenIds: ["t5"], data: { itemContainer: {} } },
          tab("t5", "https://mail.example/", "Mail", "F"),
        ],
      },
    ],
  },
};

describe("Arc import dry run", () => {
  it("reads spaces, pinned pages in order and favorites", () => {
    const parsed = parseArc(sample);
    expect(parsed.spaces).toEqual([{ name: "College", pinned: [{ url: "https://b.example/", title: "B" }, { url: "https://a.example/", title: "A" }], unpinned: 1 }]);
    expect(parsed.favorites).toEqual([{ url: "https://mail.example/", title: "Mail" }]);
    expect(summary(parsed)).toContain("1 workspaces, 2 pinned pages, 1 favorites");
  });

  it("refuses a file that is not an Arc sidebar", () => {
    expect(() => parseArc({ sidebar: {} })).toThrow(/not an Arc sidebar/);
  });
});
