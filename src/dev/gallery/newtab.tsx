import { useState } from "react";
import { NewTab } from "../../features/web/newtab";
import { fixtureTab, fixtureWorkspace } from "../fixtures/web";
import type { NasWebTree } from "../../types/nas";
import { CASES } from "./cases";
import { Connected } from "./files";

/** The new tab page's cases: a blank local tab in a workspace that holds pinned pages, recent pages, a file and a terminal; the box's files are the fixture tree's. */

const blank = { ...fixtureTab("blank", "w", 0, false, "", "about:blank"), where: "local" as const, state: "frozen" as const };

function treeWith(pins: number): NasWebTree {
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
    ],
  };
}

function Page({ pins }: { pins: number }) {
  const [tree] = useState(() => treeWith(pins));
  return (
    <div style={{ position: "relative", width: "100vw", height: "100vh" }}>
      <NewTab tree={tree} tab={blank} onAddress={() => undefined} />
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
CASES["newtab.page.offline"] = () => <Page pins={3} />;
