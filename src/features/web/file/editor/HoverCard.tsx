import { useEffect, useState } from "react";
import { MarkdownBody } from "../../../../shared/components/Markdown";
import { baseName } from "../../../../shared/lib/content/fileLink";
import type { NasCodeTarget } from "../../../../types/nas";
import { highlightLines, plainLines, type CodeRun } from "./highlight";

/** The grammar a fenced block of a hover is colored with, by the name the language server fenced it with; anything else by the file's own. */
const FENCED: Record<string, string> = {
  typescript: "ts", typescriptreact: "tsx", javascript: "js", javascriptreact: "jsx", ts: "ts", tsx: "tsx", js: "js", jsx: "jsx", python: "py", py: "py", go: "go", rust: "rs", rs: "rs", c: "c", cpp: "cpp",
  "c++": "cpp", java: "java", swift: "swift", ruby: "rb", rb: "rb", php: "php", lua: "lua", sh: "sh", bash: "sh", shell: "sh", shellscript: "sh", json: "json", jsonc: "json", yaml: "yaml", yml: "yaml",
  toml: "toml", html: "html", css: "css", xml: "xml", sql: "sql", markdown: "md", md: "md", dockerfile: "dockerfile",
};

const LEAF = (
  <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M21 3C10 4 4 10.5 4 20c9.5 0 16-5.5 17-17z" fill="currentColor" />
  </svg>
);

/** A hover's Markdown as it is drawn: code (a signature) apart from the words about it. */
export type HoverPart = { kind: "code"; text: string; ext: string } | { kind: "words"; text: string };

/** Splits a hover's Markdown at its fenced blocks. Rules a server draws between its parts (`---`) are dropped: the card spaces its parts itself. */
export function hoverParts(contents: string, ext: string): HoverPart[] {
  const parts: HoverPart[] = [];
  const words = (text: string) => {
    const kept = text.replace(/^\s*(-{3,}|\*{3,})\s*$/gm, "").trim();
    if (kept !== "") {
      parts.push({ kind: "words", text: kept });
    }
  };
  const fence = /^```([\w-]*)[^\n]*\n([\s\S]*?)\n?```[ \t]*$/gm;
  let from = 0;
  for (let found = fence.exec(contents); found !== null; found = fence.exec(contents)) {
    words(contents.slice(from, found.index));
    if (found[2]!.trim() !== "") {
      parts.push({ kind: "code", text: found[2]!, ext: FENCED[found[1]!.toLowerCase()] ?? ext });
    }
    from = found.index + found[0].length;
  }
  words(contents.slice(from));
  return parts;
}

/** A signature, in the editor's face and colors. */
function Code({ text, ext }: { text: string; ext: string }) {
  const [colored, setColored] = useState<{ of: string; lines: CodeRun[][] } | null>(null);
  useEffect(() => {
    let live = true;
    void highlightLines(text, ext).then((lines) => (live ? setColored({ of: text, lines }) : undefined));
    return () => {
      live = false;
    };
  }, [text, ext]);
  const lines = colored !== null && colored.of === text ? colored.lines : plainLines(text);
  return (
    <pre data-selectable className="code-hover__code">
      {lines.map((runs, index) => (
        <span key={index} className="block">
          {runs.length === 0 ? " " : runs.map((run, at) => (run.classes === "" ? run.text : <span key={at} className={run.classes}>{run.text}</span>))}
        </span>
      ))}
    </pre>
  );
}

/**
 * What the box's language server says of a symbol, in the editor's hover tooltip: its signature as the editor would draw it, then its documentation as the app draws Markdown, then a row that goes to
 * where it is defined (`definition`, named by its file and line when that is another file than `path`). `trouble` is a quiet line in its place when the server could not be asked.
 */
export function HoverCardView({ contents, ext, trouble, path, definition, onGo }: { contents: string; ext: string; trouble: boolean; path: string; definition: NasCodeTarget | null; onGo: (target: NasCodeTarget) => void }) {
  if (trouble) {
    return <div className="code-hover__say">{contents}</div>;
  }
  const line = definition === null ? 0 : definition.range.start.line + 1;
  return (
    <>
      {hoverParts(contents, ext).map((part, index) =>
        part.kind === "code" ? (
          <Code key={index} text={part.text} ext={part.ext} />
        ) : (
          <div key={index} data-selectable className="code-hover__words">
            <MarkdownBody content={part.text} compact />
          </div>
        ),
      )}
      {definition === null ? null : (
        <div className="code-hover__go">
          <button type="button" className="menu-item" title={definition.path} data-tip-side="beside" onClick={() => onGo(definition)}>
            <span className="menu-leaf">{LEAF}</span>
            <span className="menu-label">
              <span className="menu-text">Go to definition</span>
            </span>
            <span className="menu-count">{definition.path === path ? `Line ${line}` : `${baseName(definition.path)}:${line}`}</span>
          </button>
        </div>
      )}
    </>
  );
}
