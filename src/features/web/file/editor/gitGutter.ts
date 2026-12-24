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

/**
 * A thin gutter of bars beside the line numbers: green for added lines, amber for changed ones, and a red notch where lines were removed. Pressing a bar calls `peek` with its hunk and where it is on screen.
 * It only draws what the host last sent with {@link setHunks}.
 */
export function gitGutter(peek: (hunk: NasGitHunk, at: { top: number; left: number; bottom: number } | null) => void): Extension {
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
          peek(found, view.coordsAtPos(block.from));
          return true;
        },
      },
    }),
    EditorView.baseTheme({
      ".cm-git-gutter": { width: "7px", cursor: "pointer" },
      ".cm-git-gutter .cm-gutterElement": { display: "flex", justifyContent: "center", alignItems: "stretch", padding: "0 !important" },
      ".cm-git-bar": { width: "3px", borderRadius: "1.5px" },
      ".cm-git-added": { background: "var(--sage)" },
      ".cm-git-modified": { background: "var(--due-ink)" },
      ".cm-git-deleted": { width: "0", height: "0", alignSelf: "flex-end", borderLeft: "4px solid var(--error)", borderTop: "3px solid transparent", borderBottom: "3px solid transparent", borderRadius: "0" },
    }),
  ];
}

