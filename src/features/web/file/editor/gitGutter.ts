import { StateEffect, StateField, type Extension } from "@codemirror/state";
import { EditorView, gutter, GutterMarker } from "@codemirror/view";
import type { NasGitHunk } from "../../../../types/nas";

/** Replaces the changed stretches the gutter draws; sent when git's answer for the file changes. */
export const setHunks = StateEffect.define<readonly NasGitHunk[]>();

const hunks = StateField.define<readonly NasGitHunk[]>({
  create: () => [],
  update: (held, transaction) => transaction.effects.reduce((now, effect) => (effect.is(setHunks) ? effect.value : now), held),
});

class Bar extends GutterMarker {
  constructor(readonly kind: NasGitHunk["kind"]) {
    super();
  }
  eq(other: Bar) {
    return other.kind === this.kind;
  }
  toDOM() {
    return Object.assign(document.createElement("span"), { className: `cm-git-bar cm-git-${this.kind}` });
  }
}

const BARS = { added: new Bar("added"), modified: new Bar("modified"), deleted: new Bar("deleted") };

/** The hunk that covers a line: its lines, or for a deletion the line the removed text sat under. */
function hunkAt(list: readonly NasGitHunk[], line: number): NasGitHunk | undefined {
  return list.find((hunk) => (hunk.kind === "deleted" ? line === Math.max(1, hunk.start) : line >= hunk.start && line < hunk.start + hunk.count));
}

/** The lines of a hunk as the buffer has them now; none for a deletion. */
function linesNow(view: EditorView, hunk: NasGitHunk): string[] {
  const last = Math.min(view.state.doc.lines, hunk.start + hunk.count - 1);
  return hunk.count === 0 || hunk.start > last ? [] : view.state.sliceDoc(view.state.doc.line(hunk.start).from, view.state.doc.line(last).to).split("\n");
}

/**
 * A thin gutter of bars beside the line numbers: green for added lines, amber for changed ones, and a red notch where lines were removed. A bar is a control (it thickens under the pointer, which
 * becomes a hand only over a bar): pressing one calls `peek` with its hunk, where the pressed line is on screen, the hunk's lines as they are now and the lines the selection covers (null when nothing is selected). The rest of the gutter is inert.
 * It only draws what the host last sent with {@link setHunks}.
 */
export function gitGutter(peek: (hunk: NasGitHunk, at: { top: number; left: number; bottom: number } | null, now: string[], selection: { from: number; to: number } | null) => void): Extension {
  return [
    hunks,
    gutter({
      class: "cm-git-gutter",
      lineMarker: (view, block) => {
        const found = hunkAt(view.state.field(hunks), view.state.doc.lineAt(block.from).number);
        return found === undefined ? null : BARS[found.kind];
      },
      lineMarkerChange: (update) => update.transactions.some((transaction) => transaction.effects.some((effect) => effect.is(setHunks))),
      initialSpacer: () => BARS.added,
      domEventHandlers: {
        mousedown: (view, block) => {
          const found = hunkAt(view.state.field(hunks), view.state.doc.lineAt(block.from).number);
          if (found === undefined) {
            return false;
          }
          const chosen = view.state.selection.main;
          // A selection counts the lines it reaches into; one that ends at the very start of a line does not take that line.
          const last = view.state.doc.lineAt(chosen.to);
          const selection = chosen.empty ? null : { from: view.state.doc.lineAt(chosen.from).number, to: last.from === chosen.to && last.number > 1 ? last.number - 1 : last.number };
          peek(found, view.coordsAtPos(block.from), linesNow(view, found), selection);
          return true;
        },
      },
    }),
    EditorView.baseTheme({
      ".cm-git-gutter": { width: "7px", cursor: "default" },
      ".cm-git-gutter .cm-gutterElement:has(.cm-git-bar)": { cursor: "pointer" },
      ".cm-git-gutter .cm-gutterElement": { display: "flex", justifyContent: "center", alignItems: "stretch", padding: "0 !important" },
      ".cm-git-bar": { width: "3px", borderRadius: "1.5px", transition: "width var(--fast) var(--ease)" },
      ".cm-git-gutter .cm-gutterElement:hover .cm-git-bar:not(.cm-git-deleted)": { width: "7px" },
      ".cm-git-gutter .cm-gutterElement:hover .cm-git-deleted": { borderLeftWidth: "7px" },
      ".cm-git-added": { background: "var(--sage)" },
      ".cm-git-modified": { background: "var(--due-ink)" },
      ".cm-git-deleted": { width: "0", height: "0", alignSelf: "flex-end", borderLeft: "4px solid var(--error)", borderTop: "3px solid transparent", borderBottom: "3px solid transparent", borderRadius: "0" },
    }),
  ];
}

