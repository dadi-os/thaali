import { useDismiss } from "../../../../shared/interaction/dismiss";
import type { NasGitHunk } from "../../../../types/nas";
import { Button } from "../../../../shared/ui/Button";

const WORD = { added: "Added here", modified: "Changed here", deleted: "Removed here" } as const;

/**
 * What a changed stretch of the file was before, in a small card under its gutter bar: the lines it replaced, or a note that it is new. Nothing here undoes anything; the whole file's changes are one press away.
 * Escape or a press elsewhere closes it.
 */
export function Peek({ hunk, top, left, onShow, onClose }: { hunk: NasGitHunk; top: number; left: number; onShow: () => void; onClose: () => void }) {
  useDismiss({ open: true, onDismiss: onClose });
  const removed = hunk.removed ?? [];
  return (
    <>
      <div className="fixed inset-0 z-10" onPointerDown={onClose} aria-hidden />
      <div role="dialog" aria-label={WORD[hunk.kind]} style={{ top: Math.max(8, top + 4), left: left + 14 }} className="fixed z-20 flex max-h-72 w-[min(520px,60vw)] flex-col gap-2 rounded-xl border border-[var(--glass-border)] bg-[var(--paper)] p-3 shadow-[var(--shadow)]">
        <div className="flex items-center gap-3 text-[12.5px] text-ink-muted">
          <span className="flex-1">
            {WORD[hunk.kind]}
            {removed.length > 0 ? ` · ${removed.length} ${removed.length === 1 ? "line" : "lines"} before` : ""}
          </span>
          <Button tone="quiet" size="sm" onClick={onShow}>
            Show changes
          </Button>
        </div>
        {removed.length > 0 ? (
          <pre data-selectable className="scroll min-h-0 overflow-auto rounded-lg bg-[var(--error-fill,#f6e4e1)] px-3 py-2 font-mono text-[12.5px] leading-[1.6] whitespace-pre-wrap text-ink">
            {removed.join("\n")}
          </pre>
        ) : null}
      </div>
    </>
  );
}
