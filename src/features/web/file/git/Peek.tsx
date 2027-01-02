import { useRef } from "react";
import type { NasGitHunk } from "../../../../types/nas";
import { Popover } from "../../../../shared/overlay/Popover";
import { Button } from "../../../../shared/ui/Button";

const WORD = { added: "Added since the last commit", modified: "Changed since the last commit", deleted: "Removed since the last commit" } as const;
const WIDTH = 520;

const lines = (count: number) => `${count} ${count === 1 ? "line" : "lines"}`;

/** What a pressed gutter bar asks to be shown: its hunk, the hunk's lines as the buffer has them, and where under the pressed line the panel goes. */
export type Peeked = { hunk: NasGitHunk; now: string[]; top: number; left: number };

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

/**
 * A changed stretch of the file, before and now, under the gutter bar that was pressed: the lines the last commit had and the lines that stand in their place (one side only when lines were only
 * added or only removed). Nothing here undoes anything; the whole file's changes are one press away. Escape or a press elsewhere closes it.
 */
export function Peek({ peek: asked, onShow, onClose }: { peek: Peeked | null; onShow: () => void; onClose: () => void }) {
  // The panel keeps what it showed while it fades out.
  const last = useRef(asked);
  if (asked !== null) {
    last.current = asked;
  }
  const peek = asked ?? last.current;
  const before = peek?.hunk.removed ?? [];
  const now = peek?.now ?? [];
  return (
    // The panel hangs under the pressed line with its left edge just right of the bar, so the line numbers lead into it.
    <Popover open={asked !== null} anchor={{ x: (peek?.left ?? 0) + 14 + WIDTH / 2, y: peek?.top ?? 0, radius: 0 }} aria-label={peek === null ? undefined : WORD[peek.hunk.kind]} widthPx={WIDTH} maxHeightPx={360} reserveRoom={false} below onClose={onClose}>
      {peek === null ? null : (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-3">
          <div className="flex flex-none items-center gap-3 pl-1 text-[13px] text-ink-muted">
            <span className="min-w-0 flex-1 truncate">{WORD[peek.hunk.kind]}</span>
            <Button tone="quiet" size="sm" onClick={onShow}>
              Show all changes
            </Button>
          </div>
          {before.length > 0 ? <Side label="Before" text={before} tint="var(--error-fill)" /> : null}
          {now.length > 0 ? <Side label="Now" text={now} tint="var(--sage-fill)" /> : null}
        </div>
      )}
    </Popover>
  );
}
