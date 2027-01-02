import { useEffect, useRef, useState } from "react";
import type { NasGitHunk } from "../../../../types/nas";
import type { HunkStaging, LineRange } from "./patch";
import { Popover } from "../../../../shared/overlay/Popover";
import { highlightLines, plainLines, type CodeRun } from "../editor/highlight";

const WORD = { added: "Added lines", modified: "Changed lines", deleted: "Removed lines" } as const;
const WIDTH = 460;

/** What a pressed gutter bar asks to be shown: its hunk, the hunk's lines as the buffer has them, where under the pressed line the panel goes, and the lines of the hunk the selection covers when it covers only some. */
export type Peeked = { hunk: NasGitHunk; now: string[]; top: number; left: number; chosen: LineRange | null };

/** What the panel can do to the change, beyond showing it. */
export type PeekActions = {
  /** The file's extension, which colors the change's lines as the editor colors them. */
  ext: string;
  /** How much of the change is staged and the patches either way; null when this box or this file offers no staging. */
  staging: HunkStaging | null;
  /** Stages the change (or the chosen lines), or with `reverse` takes what is staged of it back out. */
  onStage: (patch: string, reverse: boolean) => void;
  /** Puts the change (or the chosen lines) back as the last commit had it, in the buffer, where undo takes it back. */
  onRevert: () => void;
  /** An action is under way: the rows wait. */
  busy: boolean;
  /** Why the last action was not done, in the box's words. */
  failure: string | null;
};

/** The menu's leaf, which marks the row under the pointer or the keyboard (see `Menu.tsx`). */
const LEAF = (
  <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M21 3C10 4 4 10.5 4 20c9.5 0 16-5.5 17-17z" fill="currentColor" />
  </svg>
);

/** The lines with the indent they all share taken off, so a change deep in the file starts at the panel's edge. */
export function outdent(before: readonly string[], now: readonly string[]): { before: string[]; now: string[] } {
  const filled = [...before, ...now].filter((line) => line.trim() !== "");
  const shared = filled.length === 0 ? 0 : Math.min(...filled.map((line) => line.length - line.trimStart().length));
  const cut = (lines: readonly string[]) => lines.map((line) => line.slice(Math.min(shared, line.length - line.trimStart().length)));
  return { before: cut(before), now: cut(now) };
}

/** Which lines are chosen, as a row says it: "line 9", "lines 8 to 9"; empty when the whole change is meant. */
const chosenWords = (chosen: LineRange | null): string => (chosen === null ? "" : chosen.count === 1 ? ` line ${chosen.start}` : ` lines ${chosen.start} to ${chosen.start + chosen.count - 1}`);

/** One row of the panel's menu. */
function Row({ label, disabled, title, onClick }: { label: string; disabled?: boolean; title?: string; onClick: () => void }) {
  return (
    <button type="button" role="menuitem" className="menu-item" disabled={disabled} title={title} data-tip-side="beside" onClick={onClick}>
      <span className="menu-leaf">{LEAF}</span>
      <span className="menu-label">
        <span className="menu-text">{label}</span>
      </span>
    </button>
  );
}

/**
 * A changed stretch of the file under the gutter bar that was pressed, as a menu: the lines the last commit had and the lines that stand in their place, drawn as the editor draws code (its colors, a
 * bar down the side for what went and what came, the shared indent taken off, scrolled rather than wrapped), then what can be done with it. It can be staged, taken back out of what is staged, or put
 * back as it was: Revert edits the buffer, so undo takes it back, and nothing here discards work beyond that. With some of the change's lines selected, Stage and Revert name those lines and act on
 * them, and the others are dimmed. The whole file's changes are one row away. Escape or a press elsewhere closes it.
 */
export function Peek({ peek: asked, actions, onShow, onClose }: { peek: Peeked | null; actions: PeekActions; onShow: () => void; onClose: () => void }) {
  // The panel keeps what it showed while it fades out.
  const last = useRef(asked);
  if (asked !== null) {
    last.current = asked;
  }
  const peek = asked ?? last.current;
  const { ext, staging, busy, failure } = actions;
  const chosen = peek?.chosen ?? null;
  const removed = peek?.hunk.removed;
  const shown = peek?.now;
  const [colored, setColored] = useState<{ of: Peeked; before: CodeRun[][]; now: CodeRun[][] } | null>(null);
  useEffect(() => {
    if (asked === null) {
      return undefined;
    }
    let live = true;
    const lines = outdent(asked.hunk.removed ?? [], asked.now);
    void Promise.all([highlightLines(lines.before.join("\n"), ext), highlightLines(lines.now.join("\n"), ext)]).then(([before, now]) => (live ? setColored({ of: asked, before, now }) : undefined));
    return () => {
      live = false;
    };
  }, [asked, ext]);
  const plain = outdent(removed ?? [], shown ?? []);
  const before = (removed?.length ?? 0) === 0 ? [] : colored !== null && colored.of === peek ? colored.before : plainLines(plain.before.join("\n"));
  const now = (shown?.length ?? 0) === 0 ? [] : colored !== null && colored.of === peek ? colored.now : plainLines(plain.now.join("\n"));
  const start = peek?.hunk.start ?? 0;
  const line = (runs: CodeRun[], side: "before" | "now", index: number, dim: boolean) => (
    <span key={`${side}${index}`} className="git-diff__line" data-side={side} data-dim={dim ? "" : undefined}>
      {runs.length === 0 ? " " : runs.map((run, at) => (run.classes === "" ? run.text : <span key={at} className={run.classes}>{run.text}</span>))}
    </span>
  );
  const rest = staging?.state === "part" && chosen === null ? " the rest" : "";
  return (
    // The panel hangs under the pressed line with its left edge just right of the bar, so the line numbers lead into it.
    <Popover open={asked !== null} anchor={{ x: (peek?.left ?? 0) + 14 + WIDTH / 2, y: peek?.top ?? 0, radius: 0 }} aria-label={peek === null ? undefined : WORD[peek.hunk.kind]} className="popover-glass--menu" widthPx={WIDTH} maxHeightPx={380} reserveRoom={false} below onClose={onClose}>
      {peek === null ? null : (
        <div role="menu" className="git-menu">
          <pre data-selectable className="git-diff scroll">
            {before.map((runs, index) => line(runs, "before", index, chosen !== null && !(chosen.start === start)))}
            {now.map((runs, index) => line(runs, "now", index, chosen !== null && !(start + index >= chosen.start && start + index < chosen.start + chosen.count)))}
          </pre>
          <div role="separator" className="menu-sep" />
          {failure === null ? null : (
            <div role="alert" className="git-say" data-tone="error" title={failure} data-tip-side="beside">
              {failure.split("\n")[0]}
            </div>
          )}
          {staging?.stage == null ? null : <Row label={`Stage${chosenWords(chosen)}${rest}`} disabled={busy} onClick={() => actions.onStage(staging.stage!, false)} />}
          {staging?.unstage == null ? null : <Row label="Unstage" disabled={busy} onClick={() => actions.onStage(staging.unstage!, true)} />}
          <Row label={`Revert${chosenWords(chosen)}`} disabled={busy} title="Back to the last commit. Undo takes it back." onClick={actions.onRevert} />
          <Row label="Show all changes" onClick={onShow} />
        </div>
      )}
    </Popover>
  );
}
