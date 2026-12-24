import type { CSSProperties } from "react";

/** The families of file a tab mark tells apart. */
export type FileFamily = "code" | "markdown" | "image" | "pdf" | "data" | "archive" | "media" | "text" | "config" | "generic";

/** Stroke paths on a 24-unit grid for each family, drawn for this app, in the same line weight as the shared icon set. */
const PATHS: Record<FileFamily, string> = {
  code: "M6 3h9l4 4v14H6zM14 3v5h5M10.5 12.5L8.5 14.5l2 2M13.5 12.5l2 2-2 2",
  markdown: "M6 3h9l4 4v14H6zM14 3v5h5M8.5 17v-4l1.75 2 1.75-2v4M15 13v4m-1.5-1.5L15 17l1.5-1.5",
  image: "M6 3h9l4 4v14H6zM14 3v5h5M8.5 18l2.5-3 2 2 1.5-1.5 2 2.5M9.5 12.5h.01",
  pdf: "M6 3h9l4 4v14H6zM14 3v5h5M8.5 17v-4h1.5a1.2 1.2 0 010 2.4H8.5M13 17v-4h1a2 2 0 010 4z",
  data: "M6 3h9l4 4v14H6zM14 3v5h5M8.5 12h7M8.5 15h7M8.5 18h7M12 12v6",
  archive: "M6 3h9l4 4v14H6zM14 3v5h5M11 8v2M11 11v2M11 14v2M10 17h2",
  media: "M6 3h9l4 4v14H6zM14 3v5h5M10 12.5v4l3.5-2z",
  text: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 16h5",
  config: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7M12 11.5v3M14 15.5v3",
  generic: "M6 3h9l4 4v14H6zM14 3v5h5",
};

const FAMILY_OF: Record<string, FileFamily> = {
  ts: "code", tsx: "code", js: "code", jsx: "code", mjs: "code", cjs: "code", py: "code", rs: "code", go: "code", swift: "code", kt: "code", java: "code", c: "code", h: "code", cpp: "code", hpp: "code", rb: "code", php: "code", sh: "code", zsh: "code", sql: "code", html: "code", css: "code", scss: "code", vue: "code", svelte: "code", lua: "code", ipynb: "code",
  md: "markdown", mdx: "markdown", markdown: "markdown",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", avif: "image", svg: "image", heic: "image", bmp: "image", ico: "image",
  pdf: "pdf",
  csv: "data", tsv: "data", xlsx: "data", xls: "data", ods: "data", parquet: "data", json: "data", jsonl: "data", ndjson: "data",
  zip: "archive", tar: "archive", gz: "archive", tgz: "archive", bz2: "archive", xz: "archive", "7z": "archive", rar: "archive",
  mp3: "media", wav: "media", m4a: "media", flac: "media", ogg: "media", mp4: "media", mov: "media", mkv: "media", webm: "media", avi: "media",
  txt: "text", log: "text", rtf: "text", doc: "text", docx: "text", odt: "text", pages: "text",
  yaml: "config", yml: "config", toml: "config", ini: "config", env: "config", conf: "config", plist: "config", lock: "config",
};

/** The family of file a name belongs to, by its extension; a name with no known extension is generic. */
export function familyOf(name: string): FileFamily {
  const dot = name.lastIndexOf(".");
  return (dot < 1 ? undefined : FAMILY_OF[name.slice(dot + 1).toLowerCase()]) ?? "generic";
}

/** A file family's glyph, a line drawing in the current ink. This module loads on first use, as one chunk, so a sidebar of plain pages never pays for it. */
export default function FileGlyph({ family, size, style }: { family: FileFamily; size: number; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={style} aria-hidden>
      <path d={PATHS[family]} />
    </svg>
  );
}
