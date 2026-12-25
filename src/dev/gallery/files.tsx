import { TabMark } from "../../features/web/sidebar";
import { fixtureTab } from "../fixtures/web";
import type { NasWebTab } from "../../types/nas";
import { sampleUrl } from "../fixtures/viewer-files";
import { useEffect, type ReactNode } from "react";
import { isMeshOnline } from "../../shared/api";
import { useConnection } from "../../shared/hooks/useConnection";
import {
  FileViewBody,
  useFileView,
  type FileSource,
} from "../../features/web/file/FilePreview";
import { MarkdownBody } from "../../shared/components/Markdown";
import { CASES } from "./cases";

/** The box link's and the file viewers' cases, against the fixture tree in `fixtures/files.ts`. */


/** Connects the fixture transport once and shows its children when it is online, as the app does at boot, so a case reads the fixture tree instead of the offline state. */
export function Connected({ children }: { children: ReactNode }) {
  const { state, connect } = useConnection();
  useEffect(() => {
    void connect();
  }, [connect]);
  return isMeshOnline(state) ? <>{children}</> : null;
}

CASES["files.link.message"] = () => (
  <Connected>
    <div
      data-selectable
      style={{ width: 520, padding: 24, fontSize: 15, lineHeight: 1.65 }}
    >
      <MarkdownBody
        content={[
          "I filed the answers in [hw3.zip](file:///var/home/ankur/msu/semester-5/cse-431/submissions/hw3.zip) and the notes are in the",
          "[materials folder](file:///var/home/ankur/msu/semester-5/cse-431/materials/). The earlier draft,",
          "[hw2.pdf](file:///var/home/ankur/msu/semester-5/cse-431/submissions/hw2.pdf), was removed.",
        ].join(" ")}
      />
    </div>
  </Connected>
);

/** The viewer's body for a file of `name` holding `text`, as the explorer draws it, for the colored-code cases. */
function CodeView({
  name,
  mediaType,
  text,
  source: asSource = false,
}: {
  name: string;
  mediaType: string;
  text: string;
  source?: boolean;
}) {
  const source: FileSource = {
    key: `gallery:${name}`,
    name,
    mediaType,
    size: text.length,
    url: () => "",
    loadText: () => Promise.resolve(text),
    loadBlob: () => Promise.resolve(new Blob([text])),
  };
  const view = useFileView(source);
  const { setMode } = view;
  useEffect(() => {
    if (asSource) {
      setMode("source");
    }
  }, [asSource, setMode]);
  return (
    <div style={{ display: "flex", width: 640, height: 260 }}>
      <FileViewBody view={view} />
    </div>
  );
}

const CODE = {
  py: [
    "train.py",
    "text/x-python",
    'import os\n\ndef main(argv: list[str]) -> int:\n    """Run."""\n    return len(argv) + 1  # count\n',
  ],
  txt: [
    "notes.txt",
    "text/plain",
    "Call the bank on Monday.\nBring the October statement.\n",
  ],
  md: [
    "lecture-09.md",
    "text/markdown",
    "# Lecture 9\n\n- **Paging** and `TLB` misses\n",
  ],
  tex: ["paper.tex", "text/x-tex", "\\section{Intro}\nWe show $x^2$ holds.\n"],
  makefile: ["Makefile", "text/plain", "all:\n\tgo build ./...\n"],
  xml: [
    "layout.xml",
    "application/xml",
    '<?xml version="1.0"?>\n<note id="1">\n  <to>Ankur</to>\n  <!-- hi -->\n</note>\n',
  ],
  json: [
    "config.json",
    "application/json",
    '{\n  "name": "dadi",\n  "ports": [80, 443]\n}\n',
  ],
  swift: [
    "App.swift",
    "text/x-swift",
    'import SwiftUI\n\nstruct Home: View {\n    var body: some View { Text("hi") }\n}\n',
  ],
  noext: [
    "LICENSE",
    "application/octet-stream",
    "Permission is hereby granted, free of charge.\n",
  ],
  constructor: [
    "constructor",
    "text/plain",
    "a plain file named like an Object property\n",
  ],
};
for (const [key, [name, mediaType, text]] of Object.entries(CODE)) {
  CASES[`files.code.${key}`] = () => (
    <CodeView name={name!} mediaType={mediaType!} text={text!} />
  );
}
CASES["files.code.mdsource"] = () => (
  <CodeView name={CODE.md[0]} mediaType={CODE.md[1]} text={CODE.md[2]} source />
);

/** The viewer's body for a real fixture file served by the dev server: its bytes come from the address, as a box file's come from `/fs/raw`. */
function SampleView({
  name,
  mediaType,
  shownAs = name,
}: {
  name: string;
  mediaType: string;
  shownAs?: string;
}) {
  const url = sampleUrl(name);
  const source: FileSource = {
    key: `sample:${shownAs}`,
    name: shownAs,
    mediaType,
    size: 0,
    url: () => url,
    loadText: () => fetch(url).then((response) => response.text()),
    loadBlob: () => fetch(url).then((response) => response.blob()),
  };
  const view = useFileView(source);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 760,
        height: 460,
      }}
    >
      <FileViewBody view={view} />
    </div>
  );
}

const SAMPLES = {
  docx: [
    "sample.docx",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
  xlsx: [
    "sample.xlsx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ],
  csv: ["sample.csv", "text/csv"],
  pptx: [
    "sample.pptx",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ],
  zip: ["sample.zip", "application/zip"],
  targz: ["sample.tar.gz", "application/gzip"],
  pdf: ["sample.pdf", "application/pdf"],
  mp3: ["sample.mp3", "audio/mpeg"],
  webm: ["sample.webm", "video/webm"],
  mp4: ["sample.mp4", "video/mp4"],
  svg: ["sample.svg", "image/svg+xml"],
  heic: ["sample.heic", "image/heic"],
  ipynb: ["sample.ipynb", "application/x-ipynb+json"],
  unknown: ["sample.png", "application/octet-stream", "data.bin"],
} as const;
for (const [key, [name, mediaType, shownAs]] of Object.entries(
  SAMPLES,
) as Array<[string, readonly [string, string, string?]]>) {
  CASES[`files.view.${key}`] = () => (
    <SampleView name={name} mediaType={mediaType} shownAs={shownAs} />
  );
}

/** Every combination a tab mark draws, each on the sidebar's row ground, light and dark follow the theme. */
CASES["web.tabmarks"] = () => {
  const rows: [string, Partial<NasWebTab>][] = [
    ["Page with its icon", { state: "live", favicon_url: "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' rx='4' fill='%23d9822b'/%3E%3C/svg%3E" }],
    ["Page, no icon yet", { state: "live" }],
    ["Page, unloaded", { state: "frozen" }],
    ["Markdown file", { kind: "file", path: "file:///var/home/ankur/notes.md" }],
    ["Code file", { kind: "file", path: "file:///var/home/ankur/app.ts" }],
    ["Image", { kind: "file", path: "file:///var/home/ankur/photo.png" }],
    ["PDF", { kind: "file", path: "file:///var/home/ankur/paper.pdf" }],
    ["Spreadsheet", { kind: "file", path: "file:///var/home/ankur/grades.csv" }],
    ["Archive", { kind: "file", path: "file:///var/home/ankur/backup.zip" }],
    ["Audio or video", { kind: "file", path: "file:///var/home/ankur/talk.mp4" }],
    ["Config", { kind: "file", path: "file:///var/home/ankur/app.yaml" }],
    ["Unknown type", { kind: "file", path: "file:///var/home/ankur/Makefile" }],
    ["Folder", { kind: "file", path: "file:///var/home/ankur/projects/" }],
    ["Shell running something", { kind: "terminal", terminal: { alive: true, busy: true } }],
    ["Shell at a prompt", { kind: "terminal", terminal: { alive: true, busy: false } }],
    ["Shell, gone", { kind: "terminal", terminal: { alive: false, busy: false } }],
  ];
  return (
    <div style={{ width: 300, padding: 16, display: "flex", flexDirection: "column", gap: 10, fontSize: 13.5 }}>
      {rows.map(([label, over]) => (
        <div key={label} style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <TabMark tab={{ ...fixtureTab("m", "w", 0, false, label, "https://a.example"), ...over } as NasWebTab} />
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
};
