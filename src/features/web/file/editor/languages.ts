import type { Extension } from "@codemirror/state";
import { StreamLanguage, type StreamParser } from "@codemirror/language";

/** Loads a legacy stream grammar by its export name; each is its own chunk. */
const legacy = (load: () => Promise<Record<string, unknown>>, name: string) => async (): Promise<Extension> => StreamLanguage.define((await load())[name] as StreamParser<unknown>);

const LOADERS: Record<string, () => Promise<Extension>> = {
  ts: async () => (await import("@codemirror/lang-javascript")).javascript({ typescript: true }),
  tsx: async () => (await import("@codemirror/lang-javascript")).javascript({ typescript: true, jsx: true }),
  js: async () => (await import("@codemirror/lang-javascript")).javascript(),
  mjs: async () => (await import("@codemirror/lang-javascript")).javascript(),
  cjs: async () => (await import("@codemirror/lang-javascript")).javascript(),
  jsx: async () => (await import("@codemirror/lang-javascript")).javascript({ jsx: true }),
  json: async () => (await import("@codemirror/lang-json")).json(),
  md: async () => (await import("@codemirror/lang-markdown")).markdown(),
  markdown: async () => (await import("@codemirror/lang-markdown")).markdown(),
  py: async () => (await import("@codemirror/lang-python")).python(),
  html: async () => (await import("@codemirror/lang-html")).html(),
  css: async () => (await import("@codemirror/lang-css")).css(),
  yaml: async () => (await import("@codemirror/lang-yaml")).yaml(),
  yml: async () => (await import("@codemirror/lang-yaml")).yaml(),
  rs: async () => (await import("@codemirror/lang-rust")).rust(),
  go: async () => (await import("@codemirror/lang-go")).go(),
  java: async () => (await import("@codemirror/lang-java")).java(),
  c: async () => (await import("@codemirror/lang-cpp")).cpp(),
  h: async () => (await import("@codemirror/lang-cpp")).cpp(),
  cc: async () => (await import("@codemirror/lang-cpp")).cpp(),
  cpp: async () => (await import("@codemirror/lang-cpp")).cpp(),
  hpp: async () => (await import("@codemirror/lang-cpp")).cpp(),
  sql: async () => (await import("@codemirror/lang-sql")).sql(),
  xml: async () => (await import("@codemirror/lang-xml")).xml(),
  svg: async () => (await import("@codemirror/lang-xml")).xml(),
  php: async () => (await import("@codemirror/lang-php")).php(),
  sh: legacy(() => import("@codemirror/legacy-modes/mode/shell"), "shell"),
  bash: legacy(() => import("@codemirror/legacy-modes/mode/shell"), "shell"),
  zsh: legacy(() => import("@codemirror/legacy-modes/mode/shell"), "shell"),
  toml: legacy(() => import("@codemirror/legacy-modes/mode/toml"), "toml"),
  swift: legacy(() => import("@codemirror/legacy-modes/mode/swift"), "swift"),
  rb: legacy(() => import("@codemirror/legacy-modes/mode/ruby"), "ruby"),
  lua: legacy(() => import("@codemirror/legacy-modes/mode/lua"), "lua"),
  dockerfile: legacy(() => import("@codemirror/legacy-modes/mode/dockerfile"), "dockerFile"),
};

/** The grammar for a file's extension, loaded on demand (each language is its own chunk); null for plain text, which has none. */
export async function languageFor(ext: string): Promise<Extension | null> {
  return Object.prototype.hasOwnProperty.call(LOADERS, ext) ? LOADERS[ext]!() : null;
}

const LABELS: Record<string, string> = {
  ts: "TypeScript", tsx: "TypeScript JSX", js: "JavaScript", mjs: "JavaScript", cjs: "JavaScript", jsx: "JavaScript JSX", json: "JSON", md: "Markdown", markdown: "Markdown", py: "Python", html: "HTML", css: "CSS",
  yaml: "YAML", yml: "YAML", rs: "Rust", go: "Go", java: "Java", c: "C", h: "C", cc: "C++", cpp: "C++", hpp: "C++", sql: "SQL", xml: "XML", svg: "SVG", php: "PHP", sh: "Shell", bash: "Shell", zsh: "Shell",
  toml: "TOML", swift: "Swift", rb: "Ruby", lua: "Lua", dockerfile: "Dockerfile", txt: "Plain text", text: "Plain text", csv: "CSV", tsv: "TSV", log: "Log",
};

/** What the status line calls the file's language; anything without a grammar is plain text. */
export function languageLabel(ext: string): string {
  return Object.prototype.hasOwnProperty.call(LABELS, ext) ? LABELS[ext]! : "Plain text";
}
