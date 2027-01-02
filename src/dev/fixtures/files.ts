import { ApiError } from "../../shared/api/errors";
import type { NasFileEntry, NasFileList, NasFilePath, NasFindEntry, NasFindRequest, NasFound, NasGrep, NasGrepMatch, NasUploaded } from "../../types/nas";
import { matchName } from "../../shared/lib/ux/fuzzy";
import { ago, DAY } from "./time";

const HOME = "/var/home/ankur";

const FIXTURE_REQUEST_ID = "7be0c2d4-1f9a-4a68-b5c3-2a84e0d91c57";

/** A 1x1 PNG, so an image preview has real bytes to draw. */
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

type Node = { entry: NasFileEntry; body: string | Uint8Array<ArrayBuffer>; version: number };

/** Files the fixture tree holds: path under the home, media type, age in days, contents. */
const STORY = `# Notes on the Krebs cycle

A short summary for the week-9 lab.

## What to remember

- It runs in the **mitochondrial matrix**.
- One turn makes 3 NADH, 1 FADH2 and 1 GTP.
- Citrate is the first product, oxaloacetate the last.

> Check the lab 4 handout before Friday.
`;

const FILES: Array<[string, string, number, string | Uint8Array<ArrayBuffer>]> = [
  ["msu/semester-5/cse-431/syllabus.pdf", "application/pdf", 80, "%PDF-1.4\n%fixture\n"],
  ["msu/semester-5/cse-431/materials/lecture-09.md", "text/markdown", 6, "# Lecture 9\n\nVirtual memory, page tables and the TLB.\n\n- Multi-level tables\n- Working sets\n"],
  ["msu/semester-5/cse-431/work/due.md", "text/markdown", 2, "# Due\n\n- HW3 (Nov 24)\n- Lab 5 (Dec 1)\n"],
  ["msu/semester-5/cse-431/work/solver.ts", "text/plain", 3, "export function solve(n: number): number {\n  return n <= 1 ? n : solve(n - 1) + solve(n - 2);\n}\n"],
  ["msu/semester-5/cse-431/submissions/hw3.zip", "application/zip", 1, "PK\u0003\u0004fixture"],
  ["Documents/Resume/applications/2027/TRACKER.md", "text/markdown", 5, "# Tracker\n"],
  ["Documents/Resume/personas/README.md", "text/markdown", 20, "# Personas\n"],
  ["career/resume/resume.pdf", "application/pdf", 12, "%PDF-1.4\n%fixture\n"],
  ["career/resume/headshot.png", "image/png", 40, PNG],
  ["Inbox/2026-11/receipt.png", "image/png", 4, PNG],
  ["Inbox/2026-11/notes.json", "application/json", 4, '{\n  "term": "Fall 2026",\n  "courses": ["CSE 431", "CSE 460"]\n}\n'],
  ["projects/dadi-notes.md", "text/markdown", 9, STORY],
  ["projects/thaali/src/schedule.ts", "text/plain", 1, "import { readFileSync } from \"node:fs\";\n\n/** One lab session of the course. */\nexport type Session = { week: number; room: string; starts: string };\n\nconst rooms = new Map<string, number>([[\"B-204\", 24], [\"C-110\", 18]]);\n\nexport function load(path: string): Session[] {\n  const raw = JSON.parse(readFileSync(path, \"utf8\")) as Session[];\n  return raw.filter((session) => rooms.has(session.room)).sort((a, b) => a.week - b.week);\n}\n\nexport function seats(session: Session): number {\n  return rooms.get(session.room) ?? 0;\n}\n"],
  ["projects/data/grades.csv", "text/csv", 3, "week,quiz,lab\n1,82,90\n2,76,88\n3,91,95\n4,68,79\n"],
  ["projects/data/capture.bin", "application/octet-stream", 3, Uint8Array.from([0, 1, 2, 3, 250, 251, 252, 253])],
];

const APP = `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`;

const CARD = `import type { ReactNode } from "react";
import { seats, type Session } from "../schedule";

type CardProps = {
  session: Session;
  children?: ReactNode;
};

/** One lab session as a card: the week, the room and the seats left. */
export function Card({ session, children }: CardProps) {
  const free = seats(session);
  return (
    <article className="card" data-week={session.week}>
      <h3>{\`Week \${session.week}\`}</h3>
      <p>{session.room}</p>
      <p className={free === 0 ? "full" : undefined}>{free === 0 ? "Full" : \`\${free} seats\`}</p>
      {children}
    </article>
  );
}
`;

const FORMAT = `const UNITS = ["B", "KB", "MB", "GB"] as const;

export function bytesLabel(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return \`\${unit === 0 ? value : value.toFixed(1)} \${UNITS[unit]}\`;
}

export function plural(count: number, word: string): string {
  return count === 1 ? \`1 \${word}\` : \`\${count} \${word}s\`;
}
`;

const PROJECT: Array<[string, string, string]> = [
  ["projects/thaali/README.md", "text/markdown", "# Thaali\n\nThe desktop app. Run it with \`npm run dev\`; the lab schedule lives in \`src/schedule.ts\`.\n\n- [x] Schedule\n- [ ] Rooms\n"],
  ["projects/thaali/package.json", "application/json", '{\n  "name": "thaali",\n  "private": true,\n  "scripts": {\n    "dev": "vite",\n    "build": "tsc && vite build"\n  },\n  "dependencies": {\n    "react": "^19.0.0"\n  }\n}\n'],
  ["projects/thaali/tsconfig.json", "application/json", '{\n  "compilerOptions": {\n    "strict": true,\n    "target": "ES2022",\n    "jsx": "react-jsx"\n  },\n  "include": ["src"]\n}\n'],
  ["projects/thaali/.gitignore", "", "node_modules\ndist\n.env\n"],
  ["projects/thaali/vite.config.ts", "text/plain", 'import { defineConfig } from "vite";\nimport react from "@vitejs/plugin-react";\n\nexport default defineConfig({ plugins: [react()] });\n'],
  ["projects/thaali/src/main.tsx", "text/plain", APP],
  ["projects/thaali/src/App.tsx", "text/plain", 'import { load } from "./schedule";\nimport { Card } from "./components/Card";\n\nexport function App() {\n  const sessions = load("sessions.json");\n  return (\n    <main>\n      {sessions.map((session) => (\n        <Card key={session.week} session={session} />\n      ))}\n    </main>\n  );\n}\n'],
  ["projects/thaali/src/components/Card.tsx", "text/plain", CARD],
  ["projects/thaali/src/components/Button.tsx", "text/plain", 'export function Button({ label, onPress }: { label: string; onPress: () => void }) {\n  return (\n    <button type="button" onClick={onPress}>\n      {label}\n    </button>\n  );\n}\n'],
  ["projects/thaali/src/lib/format.ts", "text/plain", FORMAT],
  ["projects/thaali/src/lib/time.ts", "text/plain", 'export const MINUTE = 60_000;\nexport const HOUR = 60 * MINUTE;\n\nexport function startsIn(starts: string, now = Date.now()): number {\n  return Date.parse(starts) - now;\n}\n'],
  ["projects/thaali/src/styles.css", "text/css", ".card {\n  border: 1px solid #ddd;\n  border-radius: 8px;\n  padding: 12px;\n}\n\n.full {\n  color: #a33;\n}\n"],
  ["projects/thaali/scripts/build.sh", "text/x-shellscript", "#!/usr/bin/env bash\nset -euo pipefail\n\nnpm run build\necho \"built\"\n"],
  ["projects/thaali/docs/diagram.svg", "image/svg+xml", '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120"><rect width="240" height="120" rx="16" fill="#5c6b52"/><circle cx="60" cy="60" r="28" fill="#e9eee4"/></svg>\n'],
  ["projects/thaali/docs/notes.md", "text/markdown", "# Notes\n\nRooms are booked a week ahead.\n"],
  ["projects/thaali/docs/page.html", "text/html", '<!doctype html>\n<html>\n  <head>\n    <title>Rooms</title>\n    <style>\n      body { font: 16px/1.5 system-ui; margin: 40px; color: #223; }\n      h1 { color: #5c6b52; }\n    </style>\n  </head>\n  <body>\n    <h1>Rooms</h1>\n    <p>B-204 seats 24. <a href="https://example.com/">Book one</a>.</p>\n    <script>document.body.append("a script ran");</script>\n  </body>\n</html>\n'],
];

/** The newest-first big folder: a thousand and some names, so lists must window their rows. */
const BIG_FOLDER = "projects/big";
const BIG_COUNT = 1400;

/** A text file past the editor's limit. */
const HUGE_FILE = "projects/huge.log";

/** Folders that hold nothing, so the empty state is reachable. */
const EMPTY_FOLDERS = ["scratch"];

/** The error Nas answers with for a path that does not exist. */
function notFound(path: string): ApiError {
  return new ApiError(`HTTP 404: {"error":{"type":"not_found","message":"${path} does not exist"}}`, "http://nas.dadi", "7be0c2d4-1f9a-4a68-b5c3-2a84e0d91c57", 404);
}

/** The error Nas answers with for a move onto a name that is taken. */
function conflict(path: string): ApiError {
  return new ApiError(`HTTP 409: {"error":{"type":"conflict","message":"${path} already exists"}}`, "http://nas.dadi", "7be0c2d4-1f9a-4a68-b5c3-2a84e0d91c57", 409);
}

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function parentOf(path: string): string {
  return path.slice(0, path.lastIndexOf("/"));
}

/** An invented home for the command bar's scenarios (`web-command`): folders end in a slash, newest first. */
export const COMMAND_PLACES = [
  "Projects/resume-site/", "Projects/lumen/", "Documents/Resumes/", "Projects/tidepool/", "School/Semester 5/BIO 210/", "Projects/lumen/src/", "Documents/Resume drafts 2026/", "Projects/paper-kites/",
  "School/Semester 5/STAT 301/", "Documents/Taxes/", "Projects/", "Documents/", "School/", "School/Semester 5/", "Inbox/", "Inbox/Downloads/", "Photos/", "Photos/Coast trip/", "Videos/",
  "Projects/resume-site/public/", "School/Semester 5/BIO 210/Lab reports/", "Projects/old-resume-builder/", "Documents/Resumes/2025 archive/", "Projects/tidepool/research notes/",
  "Documents/Resumes/resume-2026.pdf", "Projects/lumen/src/App.tsx", "Projects/resume-site/index.html", "Projects/lumen/README.md", "School/Semester 5/BIO 210/lab-4-notes.md", "Projects/lumen/package.json",
  "Projects/lumen/src/schedule.ts", "Documents/Taxes/receipt-march.png", "Documents/Resumes/cover-note.md", "Projects/resume-site/public/resume.css", "Documents/Resumes/2025 archive/resume-2025.pdf",
  "Projects/tidepool/apparatus.md", "Projects/paper-kites/plan.md",
] as const;

/**
 * The box's file tree as the explorer's fixtures: a believable home (msu, career, Inbox, projects, scratch) held in
 * memory, with the writes a page makes (upload, mkdir, move, trash) applied so they stick until the page reloads.
 * `msu/semester-5/cse-431/submissions/hw2.pdf` is the dead path: it is not here, so it stats 404.
 */
export class FixtureFiles {
  private readonly nodes = new Map<string, Node>();
  private readonly refusedOnce = new Set<string>();

  /** `places` in place of the usual home: paths under it, a folder's ending in a slash, newest first. */
  constructor(places?: readonly string[]) {
    this.addFolder(HOME, 30);
    if (places !== undefined) {
      places.forEach((place, index) => (place.endsWith("/") ? this.addFolder(`${HOME}/${place.slice(0, -1)}`, (index + 1) / 24) : this.addFile(`${HOME}/${place}`, place.endsWith(".png") ? "image/png" : "text/plain", (index + 1) * 3_600_000, `${place}\n`)));
      return;
    }
    for (const folder of EMPTY_FOLDERS) {
      this.addFolder(`${HOME}/${folder}`, 3);
    }
    for (const [relative, mediaType, days, body] of FILES) {
      this.addFile(`${HOME}/${relative}`, mediaType, days * DAY, body);
    }
    PROJECT.forEach(([relative, mediaType, body], index) => this.addFile(`${HOME}/${relative}`, mediaType, (index + 1) * 3_600_000, body));
    for (let n = 1; n <= BIG_COUNT; n += 1) {
      this.addFile(`${HOME}/${BIG_FOLDER}/item-${String(n).padStart(4, "0")}.txt`, "text/plain", n * 60_000, `item ${n}\n`);
    }
    this.addFile(`${HOME}/${HUGE_FILE}`, "text/plain", 2 * DAY, "2026-12-24 12:00:00 INFO the schedule loaded\n".repeat(55_000));
  }

  private addFolder(path: string, days: number): void {
    const parent = parentOf(path);
    if (path !== HOME && !this.nodes.has(parent)) {
      this.addFolder(parent, days);
    }
    this.nodes.set(path, { entry: { name: nameOf(path), path, kind: "folder", size: 0, modified: ago(days * DAY), media_type: "" }, body: "", version: 0 });
  }

  private addFile(path: string, mediaType: string, age: number, body: string | Uint8Array<ArrayBuffer>): NasFileEntry {
    const parent = parentOf(path);
    if (!this.nodes.has(parent)) {
      this.addFolder(parent, age / DAY);
    }
    const size = typeof body === "string" ? new TextEncoder().encode(body).length : body.length;
    const entry: NasFileEntry = { name: nameOf(path), path, kind: "file", size, modified: ago(age), media_type: mediaType, etag: `1-${size}` };
    this.nodes.set(path, { entry, body, version: 1 });
    return entry;
  }

  private node(path: string): Node {
    const node = this.nodes.get(path);
    if (node === undefined) {
      throw notFound(path);
    }
    return node;
  }

  /** `GET /fs/list`: folders first, then by name. */
  list(path: string): NasFileList {
    if (this.node(path).entry.kind !== "folder") {
      throw new ApiError(`HTTP 400: {"error":{"type":"not_a_folder","message":"${path} is not a folder"}}`, "http://nas.dadi", "7be0c2d4-1f9a-4a68-b5c3-2a84e0d91c57", 400);
    }
    const entries = [...this.nodes.values()]
      .map((node) => node.entry)
      .filter((entry) => parentOf(entry.path) === path && entry.path !== path)
      .sort((a, b) => Number(b.kind === "folder") - Number(a.kind === "folder") || a.name.localeCompare(b.name));
    return { path, entries };
  }

  /** `GET /fs/stat`: the entry, or a 404. */
  stat(path: string): NasFileEntry {
    return this.node(path).entry;
  }

  /** `GET /fs/raw`: the bytes, as text or as a blob of the file's media type. */
  raw(path: string, as: "text" | "blob"): string | Blob {
    const { entry, body } = this.node(path);
    if (as === "text") {
      return typeof body === "string" ? body : new TextDecoder().decode(body);
    }
    return new Blob([body], { type: entry.media_type });
  }

  /**
   * `POST /fs/write`: replaces a text file, or makes it when its folder holds none by that name, as Nas does. With `ifMatch` that no longer names the file the box answers 409 `file_conflict`, as Nas does, and nothing is written.
   * `outside` is the writer the file's `fs_changed` event names; the page's own save is `user`.
   */
  write(path: string, content: string, ifMatch: string | undefined): { bytes: number; etag: string } {
    if (!this.nodes.has(path) && ifMatch === undefined) {
      this.node(parentOf(path));
      this.addFile(path, "text/plain", 0, new Uint8Array(0));
    }
    const node = this.node(path);
    if (ifMatch !== undefined && ifMatch !== node.entry.etag) {
      throw new ApiError(`HTTP 409: {"error":{"type":"file_conflict","message":"${path} changed: now ${node.entry.etag}"}}`, "http://nas.dadi", FIXTURE_REQUEST_ID, 409);
    }
    node.version += 1;
    node.body = content;
    const size = new TextEncoder().encode(content).length;
    node.entry = { ...node.entry, size, modified: new Date().toISOString(), etag: `${node.version}-${size}` };
    return { bytes: size, etag: node.entry.etag! };
  }

  /** `GET /fs/folders`: every folder under the home that is not dot-named, as paths under it, newest first. */
  folders(): string[] {
    return this.find({ query: "", kind: "folder", limit: 100_000 }).entries.map((entry) => entry.path.slice(HOME.length + 1));
  }

  /** `POST /fs/find`: the paths under `cwd` that match, best first and those in `near` ahead, a page at a time; the newest first for an empty query, and what a folder holds for a path that ends in a slash. Dot names are found only by typing the dot, as Nas has it. */
  find({ query, cwd = HOME, near, kind, offset = 0, limit = 50 }: NasFindRequest & { offset?: number; limit?: number }): NasFound {
    const typed = query.trim().replace(`${HOME}/`, "").replace(/^~?\//, "");
    const hidden = (path: string) => !/(^|[\s/])\./.test(typed) && /\/\./.test(path.slice(cwd.length));
    const under = typed.endsWith("/") ? `${typed.slice(0, -1).toLowerCase()}/` : null;
    const found = [...this.nodes].flatMap(([path, { entry }]): Array<NasFindEntry & { rank: number; modified: string }> => {
      const folder = entry.kind === "folder";
      if (!path.startsWith(`${cwd}/`) || hidden(path) || (kind !== undefined && (kind === "folder") !== folder)) {
        return [];
      }
      const relative = path.slice(cwd.length + 1);
      const name = relative.slice(relative.lastIndexOf("/") + 1);
      const match = typed === "" || (under !== null && relative.toLowerCase().includes(under)) ? { rank: 0 } : matchName(typed, name, relative.slice(0, -name.length));
      return match === null ? [] : [{ path, is_dir: folder, rank: match.rank, modified: entry.modified }];
    });
    const nearer = (path: string) => Number(near !== undefined && path.startsWith(`${near}/`));
    found.sort((a, b) => nearer(b.path) - nearer(a.path) || a.rank - b.rank || (typed === "" ? 0 : Number(b.is_dir) - Number(a.is_dir) || a.path.length - b.path.length) || Date.parse(b.modified) - Date.parse(a.modified));
    const page = found.slice(offset, offset + limit).map(({ path, is_dir }) => ({ path, is_dir }));
    return { entries: page, ...(offset + limit < found.length ? { next: offset + limit } : {}), indexing: false };
  }

  /** `POST /fs/grep`: the lines under `cwd` matching the pattern (a leading \`(?i)\` ignores case), file by file in path order. */
  grep(cwd: string, pattern: string, limit: number): NasGrep {
    const insensitive = pattern.startsWith("(?i)");
    const expression = new RegExp(insensitive ? pattern.slice(4) : pattern, insensitive ? "i" : "");
    const matches: NasGrepMatch[] = [];
    for (const path of [...this.nodes.keys()].sort()) {
      const { entry, body } = this.nodes.get(path)!;
      if (!path.startsWith(`${cwd}/`) || entry.kind !== "file" || typeof body !== "string" || body.length > 200_000) {
        continue;
      }
      for (const [index, text] of body.split("\n").entries()) {
        if (expression.test(text)) {
          matches.push({ path, line: index + 1, text });
          if (matches.length === limit) {
            return { matches, truncated: true };
          }
        }
      }
    }
    return { matches, truncated: false };
  }

  /** `POST /fs/upload`: adds the file, numbering a taken name " (2)". A file named `fails-once…` is refused the first time it is sent (a 507), so the failed row and its Retry can be seen. */
  upload(form: FormData): NasUploaded {
    const folder = String(form.get("path"));
    const file = form.get("file");
    if (!(file instanceof File)) {
      throw new Error("fixtures: upload without a file part");
    }
    if (file.name.startsWith("fails-once") && !this.refusedOnce.has(file.name)) {
      this.refusedOnce.add(file.name);
      throw new ApiError('HTTP 507: {"error":{"type":"no_space","message":"The box is out of space"}}', "http://nas.dadi", "0c7f3e1a-52b8-4d09-9a6e-b1d4c8e2f305", 507);
    }
    this.node(folder);
    const free = this.freeName(folder, file.name);
    const entry = this.addFile(`${folder}/${free}`, file.type, 0, new Uint8Array(0));
    return { path: entry.path, name: free, size: file.size };
  }

  /** `POST /fs/mkdir`. */
  mkdir(path: string): NasFilePath {
    this.node(parentOf(path));
    this.addFolder(path, 0);
    return { path };
  }

  /** `POST /fs/move`: moves a file or a folder with what is under it; a 409 when `to` exists. */
  move(from: string, to: string): NasFilePath {
    this.node(from);
    if (this.nodes.has(to)) {
      throw conflict(to);
    }
    for (const [path, node] of [...this.nodes]) {
      if (path === from || path.startsWith(`${from}/`)) {
        const moved = `${to}${path.slice(from.length)}`;
        this.nodes.delete(path);
        this.nodes.set(moved, { ...node, entry: { ...node.entry, path: moved, name: nameOf(moved) } });
      }
    }
    return { path: to };
  }

  /** `POST /fs/trash`: the entry moves under ~/.trash/<day>/, where it can be moved back (Cmd-Z), as Nas keeps it. */
  trash(path: string): NasFilePath {
    this.node(path);
    const to = `${HOME}/.trash/${new Date().toISOString().slice(0, 10)}/${path.slice(HOME.length + 1)}`;
    if (!this.nodes.has(parentOf(to))) {
      this.addFolder(parentOf(to), 0);
    }
    return this.move(path, this.nodes.has(to) ? `${to}.${Date.now()}` : to);
  }

  private freeName(folder: string, name: string): string {
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    for (let n = 1, candidate = name; ; n += 1, candidate = `${stem} (${n})${ext}`) {
      if (!this.nodes.has(`${folder}/${candidate}`)) {
        return candidate;
      }
    }
  }
}
