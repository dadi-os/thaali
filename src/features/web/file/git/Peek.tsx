import { useRef } from "react";
import type { NasGitHunk } from "../../../../types/nas";
import type { HunkStaging, LineRange } from "./patch";
import { Popover } from "../../../../shared/overlay/Popover";
import { Button } from "../../../../shared/ui/Button";

const WORD = { added: "Added since the last commit", modified: "Changed since the last commit", deleted: "Removed since the last commit" } as const;
const WIDTH = 520;

const lines = (count: number) => `${count} ${count === 1 ? "line" : "lines"}`;

/** What a pressed gutter bar asks to be shown: its hunk, the hunk's lines as the buffer has them, where under the pressed line the panel goes, and the lines of the hunk the selection covers when it covers only some. */
export type Peeked = { hunk: NasGitHunk; now: string[]; top: number; left: number; chosen: LineRange | null };

/** What the panel can do to the change, beyond showing it. */
export type PeekActions = {
  /** How much of the change is staged and the patches either way; null when this box or this file offers no staging. */
  staging: HunkStaging | null;
  /** Stages the change (or the chosen lines), or with `reverse` takes what is staged of it back out. */
  onStage: (patch: string, reverse: boolean) => void;
  /** Puts the change (or the chosen lines) back as the last commit had it, in the buffer, where undo takes it back. */
  onRevert: () => void;
  /** An action is under way: the buttons wait. */
  busy: boolean;
  /** Why the last action was not done, in the box's words. */
  failure: string | null;
};

/** One side of the change: what it is, how long, and its lines on the side's tint. */
function Side({ label, text, tint }: { label: string; text: string[]; tint: string }) {
  return (
    <section aria-label={label} className="flex min-h-0 flex-col gap-1">
      <span className="flex-none text-[12px] text-ink-faint">
        {label} · {lines(text.length)}
      </span>
      <pre data-selectable className="scroll min-h-[30px] overflow-auto rounded-lg px-3 py-1.5 font-mono text-[12.5px] leading-[1.6] whitespace-pre-wrap text-ink" style={{ background: tint }}>
        {text.join("\n")}
      </pre>
    </section>
  );
}

const STAGED = { none: null, part: "Partly staged", all: "Staged" } as const;

/**
 * A changed stretch of the file, before and now, under the gutter bar that was pressed: the lines the last commit had and the lines that stand in their place (one side only when lines were only
 * added or only removed). It can be staged, taken back out of what is staged, or put back as it was: Revert edits the buffer, so undo takes it back, and nothing here discards work beyond that. With
 * some of the change's lines selected, Stage and Revert act on those lines. The whole file's changes are one press away. Escape or a press elsewhere closes it.
 */
export function Peek({ peek: asked, actions, onShow, onClose }: { peek: Peeked | null; actions: PeekActions; onShow: () => void; onClose: () => void }) {
  // The panel keeps what it showed while it fades out.
  const last = useRef(asked);
  if (asked !== null) {
    last.current = asked;
  }
  const peek = asked ?? last.current;
  const before = peek?.hunk.removed ?? [];
  const now = peek?.now ?? [];
  const { staging, busy, failure } = actions;
  const chosen = peek?.chosen ?? null;
  return (
    // The panel hangs under the pressed line with its left edge just right of the bar, so the line numbers lead into it.
    <Popover open={asked !== null} anchor={{ x: (peek?.left ?? 0) + 14 + WIDTH / 2, y: peek?.top ?? 0, radius: 0 }} aria-label={peek === null ? undefined : WORD[peek.hunk.kind]} widthPx={WIDTH} maxHeightPx={400} reserveRoom={false} below onClose={onClose}>
      {peek === null ? null : (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-3">
          <div className="flex flex-none items-baseline gap-3 pl-1 text-[13px] text-ink-muted">
            <span className="min-w-0 flex-1 truncate">{WORD[peek.hunk.kind]}</span>
            {staging === null || STAGED[staging.state] === null ? null : <span className="flex-none text-[12px] text-ink-faint">{STAGED[staging.state]}</span>}
          </div>
          {before.length > 0 ? <Side label="Before" text={before} tint="var(--error-fill)" /> : null}
          {now.length > 0 ? <Side label="Now" text={now} tint="var(--sage-fill)" /> : null}
          {chosen === null ? null : (
            <span className="flex-none pl-1 text-[12px] text-ink-faint">
              {chosen.count === 1 ? `Line ${chosen.start} is selected` : `Lines ${chosen.start} to ${chosen.start + chosen.count - 1} are selected`}: {actions.staging?.stage == null ? "Revert acts" : "Stage and Revert act"} on {chosen.count === 1 ? "it" : "them"}.
            </span>
          )}
          {failure === null ? null : (
            <span role="alert" data-selectable className="flex-none pl-1 text-[12.5px] leading-[18px] whitespace-pre-wrap text-error">
              {failure}
            </span>
          )}
          <div className="flex flex-none items-center gap-1">
            {staging?.stage == null ? null : (
              <Button tone="quiet" size="sm" disabled={busy} onClick={() => actions.onStage(staging.stage!, false)}>
                Stage
              </Button>
            )}
            {staging?.unstage == null ? null : (
              <Button tone="quiet" size="sm" disabled={busy} onClick={() => actions.onStage(staging.unstage!, true)}>
                Unstage
              </Button>
            )}
            <Button tone="quiet" size="sm" disabled={busy} title="Puts these lines back as the last commit had them. Undo takes it back." onClick={actions.onRevert}>
              Revert
            </Button>
            <span className="flex-1" />
            <Button tone="quiet" size="sm" onClick={onShow}>
              Show all changes
            </Button>
          </div>
        </div>
      )}
    </Popover>
  );
}
