import { Popover, type PopoverAnchor } from "../../../../shared/overlay/Popover";
import { GitMarkView } from "./GitMarkView";
import { changedFiles, stateWords, upstreamWords, type GitIndex } from "./status";

/** Props of {@link BranchPanel}. */
export type BranchPanelProps = {
  /** What git says now; the panel follows it while open. */
  git: GitIndex;
  /** Where the branch is in the header (the middle of its lower edge), or null while the panel is shut. */
  anchor: PopoverAnchor | null;
  /** Shows a changed file; the panel closes itself first. */
  onOpen: (path: string) => void;
  onClose: () => void;
};

/**
 * What the header's branch stands for, under it: the branch and the commit it is on, where it stands against the branch it follows, anything git is in the middle of, and the files changed since the
 * last commit, each a press away. It only reads: nothing here switches, commits, pushes or undoes. Escape or a press elsewhere closes it.
 */
export function BranchPanel({ git, anchor, onOpen, onClose }: BranchPanelProps) {
  const files = changedFiles(git);
  const busy = stateWords(git.state);
  return (
    <Popover open={anchor !== null} anchor={anchor ?? { x: 0, y: 0, radius: 0 }} aria-label="Branch and changes" widthPx={320} maxHeightPx={440} reserveRoom={false} below onClose={onClose}>
      <div className="flex flex-none flex-col gap-1 px-4 pt-4 pb-3">
        <div className="flex items-baseline gap-3">
          <span data-selectable className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">
            {git.detached ? "Detached HEAD" : git.branch}
          </span>
          {git.head === "" ? null : (
            <span data-selectable className="flex-none font-numeric text-[12px] text-ink-faint">
              {git.head.slice(0, 7)}
            </span>
          )}
        </div>
        <span className="text-[13px] leading-[18px] text-ink-muted">{git.detached ? "On a commit, not a branch" : upstreamWords(git)}</span>
        {busy === null ? null : <span className="text-[13px] leading-[18px] text-[var(--due-ink)]">{busy}</span>}
      </div>
      <div className="flex min-h-0 flex-1 flex-col border-t border-rule px-2 pt-2 pb-2">
        {files.length === 0 ? (
          <span className="px-2 py-1 text-[13px] text-ink-muted">Nothing changed since the last commit</span>
        ) : (
          <>
            <span className="flex-none px-2 pb-1 text-[12px] text-ink-faint">
              {files.length}
              {git.partial ? " or more" : ""} changed since the last commit
            </span>
            <ul className="scroll m-0 min-h-0 flex-1 list-none overflow-auto p-0" aria-label="Changed files">
              {files.map((file) => (
                <li key={file.path}>
                  <button type="button" title={file.path} onClick={() => (onClose(), onOpen(file.path))} className="ui-trans ui-hover-fill flex h-7 w-full items-center gap-2 rounded-lg px-2 text-left text-[13px]">
                    <GitMarkView mark={file.mark} />
                    <span className={`flex-none ${file.mark === "deleted" ? "text-ink-muted line-through decoration-ink-ghost" : "text-ink"}`}>{file.name}</span>
                    <span className="min-w-0 flex-1 truncate text-[12px] text-ink-faint">{file.inside}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Popover>
  );
}
