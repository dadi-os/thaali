import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { NasGitBranch, NasGitBranches } from "../../../../types/nas";
import { Popover, type PopoverAnchor } from "../../../../shared/overlay/Popover";
import { Icon } from "../../../../shared/ui/Icon";
import { baseName } from "../../../../shared/lib/content/fileLink";
import { GitMarkView } from "./GitMarkView";
import { changedFiles, gitWords, readRefusal, stateWords, upstreamWords, type GitIndex, type GitMark, type Refusal } from "./status";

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

/** The menu's leaf, which marks the row under the pointer or the keyboard (see `Menu.tsx`). */
const LEAF = (
  <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M21 3C10 4 4 10.5 4 20c9.5 0 16-5.5 17-17z" fill="currentColor" />
  </svg>
);

/** How far a branch is from the one it follows, as the header's arrows say it. */
const distance = (ahead: number | undefined, behind: number | undefined): string => [ahead ? `↑${ahead}` : "", behind ? `↓${behind}` : ""].filter(Boolean).join(" ");

/**
 * What the header's branch stands for, as a menu under it. The branch the work is on leads, ticked, with how far it is from the branch it follows; its tooltip says the commit and that distance in
 * words. Where the box can switch branches, a field finds one by typing and the other branches follow: the local ones, then the remote ones no local branch follows yet (choosing one makes the local
 * branch that follows it). A switch git refuses is said in a line, with the files in the way as rows that open them and git's own words in the line's tooltip; nothing is forced. Under the branches
 * are the files changed since the last commit, each a row that opens it. Nothing here commits, pushes or discards. Escape or a press elsewhere closes it.
 */
export function BranchPanel({ git, anchor, onOpen, branches, onSwitch, onClose }: BranchPanelProps) {
  const [query, setQuery] = useState("");
  const [going, setGoing] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const open = anchor !== null;
  const can = branches != null && onSwitch !== undefined;
  // Each opening starts clean, in the field.
  useEffect(() => {
    if (open) {
      setQuery("");
      setRefusal(null);
      setGoing(null);
      field.current?.focus();
    }
  }, [open, can]);

  const files = changedFiles(git);
  const busy = stateWords(git.state);
  const wanted = query.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(wanted);
  const followed = new Set(branches?.local.map((branch) => branch.upstream));
  const local = (branches?.local ?? []).filter((branch) => branch.name !== branches?.current && matches(branch.name));
  const remote = (branches?.remote ?? []).filter((branch) => !followed.has(branch.name) && matches(branch.name));
  const here = git.detached ? "Detached HEAD" : git.branch;
  const showHere = wanted === "" || matches(here);

  const go = async (branch: string, isRemote: boolean) => {
    if (onSwitch === undefined || going !== null) {
      return;
    }
    setGoing(branch);
    setRefusal(null);
    try {
      await onSwitch(branch, isRemote);
      onClose();
    } catch (error) {
      setRefusal(readRefusal(gitWords(error), branch));
      setGoing(null);
      field.current?.focus();
    }
  };
  const first = local[0] !== undefined ? { name: local[0].name, remote: false } : remote[0] !== undefined ? { name: remote[0].name, remote: true } : null;

  /** Up and down walk the field and the rows, as in any menu. */
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      return;
    }
    const stops = [...(menu.current?.querySelectorAll<HTMLElement>("input, button.menu-item:not(:disabled)") ?? [])];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    event.preventDefault();
    stops[(at + (event.key === "ArrowDown" ? 1 : -1) + stops.length) % stops.length]?.focus();
  };

  const branchRow = (branch: NasGitBranch, isRemote: boolean) => (
    <button key={`${isRemote ? "r" : "l"}:${branch.name}`} type="button" role="menuitem" className="menu-item" disabled={going !== null && going !== branch.name} title={isRemote ? `Makes a local branch that follows ${branch.name}` : undefined} data-tip-side="beside" onClick={() => void go(branch.name, isRemote)}>
      <span className="menu-leaf">{LEAF}</span>
      <span className="menu-label">
        <span className="menu-text">{branch.name}</span>
      </span>
      <span className="menu-count">{going === branch.name ? "Switching" : distance(branch.ahead, branch.behind)}</span>
    </button>
  );
  const fileRow = (path: string, name: string, inside: string, mark: GitMark | null) => (
    <button key={path} type="button" role="menuitem" className="menu-item" title={path} data-tip-side="beside" onClick={() => (onClose(), onOpen(path))}>
      <span className="git-row__mark">{mark === null ? null : <GitMarkView mark={mark} />}</span>
      <span className={`menu-text flex-none ${mark === "deleted" ? "line-through decoration-ink-ghost" : ""}`}>{name}</span>
      <span className="git-row__where">{inside}</span>
    </button>
  );
  const others = local.length + remote.length;
  const showFiles = wanted === "" && files.length > 0;

  return (
    <Popover open={open} anchor={anchor ?? { x: 0, y: 0, radius: 0 }} aria-label="Branch and changes" className="popover-glass--menu" widthPx={264} maxHeightPx={430} reserveRoom={false} below onClose={onClose}>
      <div ref={menu} role="menu" className="git-menu" onKeyDown={move}>
        {can ? (
          <label className="git-field">
            <Icon name="search" size={15} />
            <input
              ref={field}
              aria-label="Switch branch"
              placeholder="Switch branch"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && wanted !== "" && first !== null) {
                  void go(first.name, first.remote);
                }
              }}
            />
          </label>
        ) : null}
        <div className="git-menu__rows scroll">
          {refusal === null ? null : (
            <>
              <div role="alert" className="git-say" data-tone="due" title={refusal.full} data-tip-side="beside">
                {refusal.line}
              </div>
              {refusal.files.map((file) => fileRow(`${git.root}/${file}`, baseName(file), file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "", git.files.get(`${git.root}/${file}`) ?? null))}
              <div role="separator" className="menu-sep" />
            </>
          )}
          {showHere ? (
            <div className="menu-item" data-on="" aria-current="true" title={[git.head.slice(0, 7), git.detached ? "On a commit, not a branch" : upstreamWords(git)].filter(Boolean).join(" · ")} data-tip-side="beside">
              <span className="menu-leaf">{LEAF}</span>
              <span className="menu-label">
                <span data-selectable className="menu-text">
                  {here}
                </span>
              </span>
              <span className="menu-count">{distance(git.ahead, git.behind)}</span>
              <span className="menu-tick">
                <Icon name="check" size={13} />
              </span>
            </div>
          ) : null}
          {busy === null || wanted !== "" ? null : (
            <div className="git-say" data-tone="due">
              {busy}
            </div>
          )}
          {local.map((branch) => branchRow(branch, false))}
          {remote.length > 0 && (showHere || local.length > 0) ? <div role="separator" className="menu-sep" /> : null}
          {remote.map((branch) => branchRow(branch, true))}
          {wanted !== "" && others === 0 && !showHere ? <div className="git-say">No branch has “{query.trim()}” in its name</div> : null}
          {showFiles ? (
            <>
              <div role="separator" className="menu-sep" />
              {files.map((file) => fileRow(file.path, file.name, file.inside, file.mark))}
              {git.partial ? <div className="git-say">and more</div> : null}
            </>
          ) : null}
        </div>
      </div>
    </Popover>
  );
}
