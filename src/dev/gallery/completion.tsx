import { useMemo } from "react";
import { EditorState } from "@codemirror/state";
import Editor from "../../features/web/file/editor";
import { CASES } from "./cases";
import { Connected } from "./files";

const SOURCE = [
  'import { Button } from "./components/Button";',
  'import { Card } from "./comp',
  "",
  "export function renderCardList(cards: string[]) {",
  "  const renderedCards = cards.map((card) => card);",
  "  return renderedCards;",
  "}",
  "",
  "const rendered",
].join("\n");

const LATEX = ["\\section{Intro}", "", "We have $x = \\fra"].join("\n");

const NOTES = ["# Notes", "", "See [the card](./src/components/", "", "Then $\\fra$"].join("\n");

function EditorCase({ path, ext, text, line, col, endLine }: { path: string; ext: string; text: string; line: number; col: number; endLine?: number }) {
  const held = useMemo(() => new Map<string, EditorState>(), []);
  return (
    <div style={{ width: 760, height: 360, padding: 12, background: "var(--bone)" }}>
      <Editor path={path} text={text} ext={ext} held={held} unsaved={false} base={text} readOnly={false} compare={null} viewState={undefined} reveal={{ path, line, col, nonce: 1, ...(endLine === undefined ? {} : { endLine }) }} onDirty={() => {}} onEdit={() => {}} onBlur={() => {}} onView={() => {}} hunks={[]} onHover={null} onDefine={null} server={null} onPeek={() => {}} handle={null} />
    </div>
  );
}

CASES["completion.code"] = () => (
  <Connected>
    <EditorCase path="/var/home/ankur/projects/thaali/src/App.tsx" ext="tsx" text={SOURCE} line={9} col={15} />
  </Connected>
);
CASES["completion.path"] = () => (
  <Connected>
    <EditorCase path="/var/home/ankur/projects/thaali/src/App.tsx" ext="tsx" text={SOURCE} line={2} col={29} />
  </Connected>
);
CASES["completion.markdown"] = () => (
  <Connected>
    <EditorCase path="/var/home/ankur/projects/thaali/NOTES.md" ext="md" text={NOTES} line={3} col={33} />
  </Connected>
);
CASES["completion.latex"] = () => (
  <Connected>
    <EditorCase path="/var/home/ankur/projects/thaali/paper.tex" ext="tex" text={LATEX} line={3} col={18} />
  </Connected>
);
CASES["files.reveal.range"] = () => (
  <Connected>
    <EditorCase path="/var/home/ankur/projects/thaali/src/App.tsx" ext="tsx" text={SOURCE} line={4} col={1} endLine={7} />
  </Connected>
);
