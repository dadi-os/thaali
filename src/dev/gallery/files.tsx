import { sampleUrl } from "../fixtures/viewer-files";
import { useEffect, type ReactNode } from "react";
import { isMeshOnline } from "../../shared/api";
import { useConnection } from "../../shared/hooks/useConnection";
import { FileModal } from "../../shared/components/Files";
import {
  FileViewBody,
  useFileView,
  type FileSource,
} from "../../shared/components/Files/FilePreview";
import { MarkdownBody } from "../../shared/components/Markdown";
import type { NasFileEntry } from "../../types/nas";
import { CASES } from "./cases";

/** The file explorer's and the box link's cases, against the fixture tree in `fixtures/files.ts`. */

const noop = () => undefined;
const HOME = "/var/home/dadi";
const COURSE = `${HOME}/msu/semester-5/cse-431`;

/** Connects the fixture transport once and shows its children when it is online, as the app does at boot, so a case reads the fixture tree instead of the offline state. */
export function Connected({ children }: { children: ReactNode }) {
  const { state, connect } = useConnection();
  useEffect(() => {
    void connect();
  }, [connect]);
  return isMeshOnline(state) ? <>{children}</> : null;
}

/** The explorer opened at `path` in a window of `width` x `height` (1440 x 900 by default), as the modal sits over the app. */
function explorer(
  path: string,
  props: { onPick?: (entries: NasFileEntry[]) => void } = {},
  width = 1440,
  height = 900,
) {
  return (
    <Connected>
      <div style={{ position: "relative", width, height }}>
        <FileModal scoped path={path} onClose={noop} {...props} />
      </div>
    </Connected>
  );
}

/** Adds the row at `path` to the selection with a Command-click once it has listed, as a person would. */
function SelectAlso({
  path,
  children,
}: {
  path: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const timer = window.setInterval(() => {
      const row = [...document.querySelectorAll("[data-path]")].find(
        (el) => el.getAttribute("data-path") === path,
      );
      if (row !== undefined) {
        window.clearInterval(timer);
        row.dispatchEvent(
          new MouseEvent("click", { bubbles: true, metaKey: true }),
        );
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [path]);
  return <>{children}</>;
}

CASES["files.explorer.folder"] = () =>
  explorer(`${COURSE}/materials/lecture-09.md`);
CASES["files.explorer.narrow"] = () =>
  explorer(`${COURSE}/materials/lecture-09.md`, {}, 760, 640);
CASES["files.explorer.image"] = () =>
  explorer(`${HOME}/career/resume/headshot.png`);
CASES["files.explorer.dead"] = () => explorer(`${COURSE}/submissions/hw2.pdf`);
CASES["files.explorer.empty"] = () => explorer(`${HOME}/scratch/`);
CASES["files.explorer.pick"] = () => (
  <SelectAlso path={`${COURSE}/work`}>
    {explorer(`${COURSE}/syllabus.pdf`, { onPick: noop })}
  </SelectAlso>
);

CASES["files.link.message"] = () => (
  <Connected>
    <div
      data-selectable
      style={{ width: 520, padding: 24, fontSize: 15, lineHeight: 1.65 }}
    >
      <MarkdownBody
        content={[
          "I filed the answers in [hw3.zip](box:///var/home/dadi/msu/semester-5/cse-431/submissions/hw3.zip) and the notes are in the",
          "[materials folder](box:///var/home/dadi/msu/semester-5/cse-431/materials/). The earlier draft,",
          "[hw2.pdf](box:///var/home/dadi/msu/semester-5/cse-431/submissions/hw2.pdf), was removed.",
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
