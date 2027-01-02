import { useEffect, useRef, useState } from "react";
import type { NasGitBranch, NasGitBranches } from "../../../../types/nas";
import { Popover, type PopoverAnchor } from "../../../../shared/overlay/Popover";
import { Segmented } from "../../../../shared/ui/Segmented";
import { GitMarkView } from "./GitMarkView";
import { changedFiles, gitWords, stateWords, upstreamWords, type GitIndex } from "./status";

/** Props of {@link BranchPanel}. */
export type BranchPanelProps = {
  /** What git says now; the panel follows it while open. */
  git: GitIndex;
  /** Where the branch is in the header (the middle of its lower edge), or null while the panel is shut. */
  anchor: PopoverAnchor | null;
  /** Shows a changed file; the panel closes itself first. */
  onOpen: (path: string) => void;
  /** The repository's branches: undefined while they are being read, null when this box cannot list or switch them, so switching is not offered. */
  branches?: NasGitBranches | null;
  /** Switches to a branch as `git switch` does; `remote` for a remote-tracking one. Rejects with the box's answer when git refuses. */
  onSwitch?: (branch: string, remote: boolean) => Promise<void>;
  onClose: () => void;
};

/** A branch's distance from the one it follows, as the header's arrows say it. */
const distance = (branch: NasGitBranch): string => [branch.ahead ? `↑${branch.ahead}` : "", branch.behind ? `↓${branch.behind}` : ""].filter(Boolean).join(" ");

/**
 * The branches to switch to, found by typing: the local ones, then the remote ones no local branch follows yet (choosing one makes the local branch that follows it). The branch the work is on is
 * marked and is not a button. What git refuses is said in git's words and nothing is forced.
 */
function Branches({ branches, onSwitch, onDone }: { branches: NasGitBranches; onSwitch: (branch: string, remote: boolean) => Promise<void>; onDone: () => void }) {
  const [query, setQuery] = useState("");
  const [going, setGoing] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const followed = new Set(branches.local.map((branch) => branch.upstream));
  const wanted = query.trim().toLowerCase();
  const groups = [
    { title: "Local", remote: false, list: branches.local },
    { title: "Remote", remote: true, list: branches.remote.filter((branch) => !followed.has(branch.name)) },
  ].map((group) => ({ ...group, list: group.list.filter((branch) => branch.name.toLowerCase().includes(wanted)) }));
  const go = async (branch: string, remote: boolean) => {
    setGoing(branch);
    setRefusal(null);
    try {
      await onSwitch(branch, remote);
      onDone();
    } catch (error) {
      setRefusal(gitWords(error));
      setGoing(null);
    }
  };
  const first = groups.flatMap((group) => group.list.filter((branch) => group.remote || branch.name !== branches.current).map((branch) => ({ branch, remote: group.remote })))[0];
  return (
    <>
      <input
        ref={field}
        aria-label="Find a branch"
        placeholder="Find a branch"
        autoComplete="off"
        spellCheck={false}
        value={query}
        disabled={going !== null}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && first !== undefined) {
            void go(first.branch.name, first.remote);
          }
        }}
        className="mx-2 mb-2 h-7 flex-none rounded-lg border border-rule bg-transparent px-2 text-[13px] text-ink outline-none placeholder:text-ink-faint focus:border-[var(--sage)]"
      />
      {refusal === null ? null : (
        <span role="alert" data-selectable className="mx-2 mb-2 flex-none rounded-lg bg-[var(--error-fill)] px-2 py-1.5 text-[12.5px] leading-[18px] whitespace-pre-wrap text-ink">
          {refusal}
        </span>
      )}
      <div className="scroll min-h-0 flex-1 overflow-auto">
        {groups.map((group) =>
          group.list.length === 0 ? null : (
            <ul key={group.title} aria-label={`${group.title} branches`} className="m-0 list-none p-0 pb-1">
              <li className="px-2 pb-1 text-[12px] text-ink-faint">{group.title}</li>
              {group.list.map((branch) => {
                const here = !group.remote && branch.name === branches.current;
                const row = (
                  <>
                    <span className={`min-w-0 flex-1 truncate ${here ? "font-semibold text-ink" : "text-ink"}`}>{branch.name}</span>
                    <span className="flex-none font-numeric text-[12px] text-ink-faint">{going === branch.name ? "Switching…" : here ? "On it" : distance(branch)}</span>
                  </>
                );
                return (
                  <li key={branch.name}>
                    {here ? (
                      <span aria-current="true" className="flex h-7 items-center gap-2 px-2 text-[13px]">
                        {row}
                      </span>
                    ) : (
                      <button type="button" title={group.remote ? `Switch to ${branch.name} as a local branch that follows it` : `Switch to ${branch.name}`} disabled={going !== null} onClick={() => void go(branch.name, group.remote)} className="ui-trans ui-hover-fill flex h-7 w-full items-center gap-2 rounded-lg px-2 text-left text-[13px] disabled:opacity-60">
                        {row}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ),
        )}
        {groups.every((group) => group.list.length === 0) ? <span className="block px-2 py-1 text-[13px] text-ink-muted">No branch by that name</span> : null}
        {branches.truncated ? <span className="block px-2 py-1 text-[12px] text-ink-faint">Only the newest branches are listed</span> : null}
      </div>
    </>
  );
}

/**
 * What the header's branch stands for, under it: the branch and the commit it is on, where it stands against the branch it follows, anything git is in the middle of, and the files changed since the
 * last commit, each a press away. Its other side switches to another branch, where the box can. Nothing here commits, pushes, forces or undoes. Escape or a press elsewhere closes it.
 */
export function BranchPanel({ git, anchor, onOpen, branches, onSwitch, onClose }: BranchPanelProps) {
  const files = changedFiles(git);
  const busy = stateWords(git.state);
  const [side, setSide] = useState<"changes" | "branches">("changes");
  // The panel opens on what is changed each time.
  useEffect(() => {
    if (anchor === null) {
      setSide("changes");
    }
  }, [anchor]);
  const switching = side === "branches" && branches != null && onSwitch !== undefined;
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
        {branches == null || onSwitch === undefined ? null : (
          <div className="pt-2">
            <Segmented size="sm" label="Show" value={side} onChange={setSide} options={[{ value: "changes", label: "Changes" }, { value: "branches", label: "Branches" }]} />
          </div>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col border-t border-rule px-2 pt-2 pb-2">
        {switching ? (
          <Branches branches={branches} onSwitch={onSwitch} onDone={onClose} />
        ) : files.length === 0 ? (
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
