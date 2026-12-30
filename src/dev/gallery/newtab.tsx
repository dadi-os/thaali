import { useState } from "react";
import { TabStage } from "../../features/web/command/stage";
import { fixtureTab, fixtureWorkspace } from "../fixtures/web";
import type { NasWebTree } from "../../types/nas";
import { CASES } from "./cases";
import { Connected } from "./files";

/** The new tab page's cases (the stage with its bar over the leaves): a new tab in a workspace that holds pinned pages, recent pages, a file and a terminal; the box's files are the fixture tree's. */

const blank = fixtureTab("blank", "w", 0, false, "", "", { kind: "new", state: "frozen" });

function treeWith(pins: number, recent = 0): NasWebTree {
  const pinned = Array.from({ length: pins }, (_, i) => fixtureTab(`p${i}`, "w", i, true, ["GitHub", "Linear", "Docs", "Calendar", "Mail"][i] ?? `Pinned ${i}`, `https://${["github.com", "linear.app", "docs.example", "calendar.example", "mail.example"][i] ?? `p${i}.example`}/`));
  return {
    rev: 1,
    workspaces: [fixtureWorkspace("w", "W", 0)],
    folders: [],
    tabs: [
      blank,
      ...pinned,
      { ...fixtureTab("r1", "w", 1, false, "Thaali release checklist · Notion", "https://notion.example/thaali-release"), last_used_at: "2026-12-24T09:00:00Z" },
      { ...fixtureTab("r2", "w", 2, false, "Course schedule", "https://msu.example/cse-431/schedule"), last_used_at: "2026-12-24T08:00:00Z" },
      { ...fixtureTab("f1", "w", 3, false, "notes.md", "", { kind: "file", path: "file:///var/home/ankur/projects/thaali/docs/notes.md" }), last_used_at: "2026-12-24T07:30:00Z" },
      { ...fixtureTab("t1", "w", 4, false, "Terminal", "", { kind: "terminal" }), last_used_at: "2026-12-24T07:00:00Z" },
      ...Array.from({ length: recent }, (_, i) => ({ ...fixtureTab(`m${i}`, "w", 5 + i, false, `Reading ${i + 1}`, `https://reading.example/${i + 1}`), last_used_at: "2026-12-23T07:00:00Z" })),
    ],
  };
}

function Page({ pins, recent }: { pins: number; recent?: number }) {
  const [tree] = useState(() => treeWith(pins, recent));
  return (
    <div style={{ position: "relative", width: "100vw", height: "100vh" }}>
      <div className="web-region" style={{ position: "absolute", inset: 0 }}>
        <TabStage tree={tree} tab={blank}>
          {null}
        </TabStage>
      </div>
    </div>
  );
}

CASES["newtab.page"] = () => (
  <Connected>
    <Page pins={4} />
  </Connected>
);
CASES["newtab.page.bare"] = () => (
  <Connected>
    <Page pins={0} />
  </Connected>
);
CASES["newtab.page.many"] = () => (
  <Connected>
    <Page pins={9} recent={20} />
  </Connected>
);
CASES["newtab.page.offline"] = () => <Page pins={3} />;
