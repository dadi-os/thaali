import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { nas } from "../../../../shared/api";
import { InlineName } from "../../../../shared/ui/InlineName";
import { BOX_HOME, parentPath, tilde } from "../../../../shared/lib/content/fileLink";
import { crumbs } from "./model";
import { AnchoredMenu } from "../../../../shared/overlay/AnchoredMenu";
import { runMenuAction } from "../../../../shared/desktop/menu";
import type { ActionList } from "../../../../shared/interaction/actions";
import { shortcutLabel } from "../../../../shared/interaction/shortcuts";
import { IconButton } from "../../../../shared/ui/Button";
import type { NasFileEntry } from "../../../../types/nas";
import type { GitIndex } from "../git/status";
import { BranchPanel } from "../git/BranchPanel";
import { GIT_KEY } from "../git/useGit";
import type { PopoverAnchor } from "../../../../shared/overlay/Popover";
import { useIde } from "./context";
import { StageDisplay, StageLeft, StageRight, useStageHost } from "../../command/stage";

/** Props of {@link Header}. */
export type HeaderProps = {
  /** What the stage shows: a file or a folder of the tree's root. */
  path: string;
  /** The entry, for the actions menu; null while it is not known (loading, gone). */
  entry: NasFileEntry | null;
  /** What the file is doing now: Editing, Saving, who changed it. Shown beside the address, in the place of the facts. */
  status?: ReactNode;
  /** The quiet facts of what is shown: a folder's item count, a file's size. */
  facts?: ReactNode;
  /** The shown document's own entries of the ellipsis menu, above the common ones. */
  extra?: ActionList;
  /** A control of the shown document that leads the right side and never gives way: the switch between a file's rendered form and its text. */
  lead?: ReactNode;
};

/** The branch as the header says it, and the whole of it for its tooltip. */
export function branchWords(git: GitIndex): { short: string; tip: string } {
  const moved = [git.ahead > 0 ? `↑${git.ahead}` : "", git.behind > 0 ? `↓${git.behind}` : ""].filter(Boolean).join(" ");
  const changed = git.files.size;
  const tip = [
    git.detached ? "Detached HEAD" : `On branch ${git.branch}`,
    git.ahead > 0 ? `${git.ahead} ${git.ahead === 1 ? "commit" : "commits"} ahead` : "",
    git.behind > 0 ? `${git.behind} behind` : "",
    changed === 0 ? "No changes" : `${changed} changed ${changed === 1 ? "file" : "files"}${git.partial ? " or more" : ""}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return { short: [git.detached ? "detached" : git.branch, moved].filter(Boolean).join(" "), tip };
}

/**
 * The file tab's part of the tab header (`command/stage.tsx`), the same in a folder and in a file so nothing moves between them: back and forward along the places shown at the left; in the bar, at
 * rest, where you are (each folder in it goes there; pressed anywhere else, or on ⌘⇧P, the bar is typed in and finds files and folders, those near this one first); at the right the switch between a file's two views where it has them, what the file is
 * doing or the quiet facts of what is shown, the branch (a press shows what it stands for, `git/BranchPanel.tsx`), the ellipsis menu and, last, the X that closes the tab. In a narrow tab the facts give way first, then the branch.
 */
export function Header({ path, entry, status, facts, extra = [], lead }: HeaderProps) {
  const { session, actionsFor, naming, git } = useIde();
  useSyncExternalStore(session.subscribe, session.snapshot);
  const renaming = session.naming?.kind === "rename" && session.naming.at === "header" && session.naming.entry.path === path ? session.naming.entry : null;
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [branchAt, setBranchAt] = useState<PopoverAnchor | null>(null);
  // The press that closes the panel (a press outside it) is also a press on the branch: it must not open it again.
  const branchWasOpen = useRef(false);
  const queryClient = useQueryClient();
  // The branches are read when the panel opens; git_changed reads them again. Null from a box that cannot switch, so the panel does not offer it.
  const branches = useQuery({ queryKey: [...GIT_KEY, "branches", git?.root], queryFn: ({ signal }) => nas.gitBranches(git!.root, signal), enabled: git !== null && branchAt !== null, staleTime: Infinity, retry: false });
  const parts = crumbs(session.root, path);
  const folder = entry?.kind === "folder" || (entry === null && path === session.root);
  const scope = entry?.kind === "folder" || entry === null ? path : parentPath(path);
  useStageHost({
    address: `${tilde(path)}${folder && path !== BOX_HOME ? "/" : ""}`,
    near: scope,
    recent: session.recent(),
    go: (to) => {
      if (to.kind === "file") {
        if (to.target.folder) session.enter(to.target.path);
        else session.choose(to.target.path);
      }
    },
  });
  // The trail is drawn in the header through a portal, which may not be there on the first pass: it is held as state so the watch starts when it is.
  const [trail, setTrail] = useState<HTMLElement | null>(null);
  // The address is cut from the left: whole folders give way to an ellipsis, nearest the root first, until it fits.
  const [skip, setSkip] = useState(0);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    if (trail === null || typeof ResizeObserver === "undefined") return undefined;
    const watch = new ResizeObserver(() => setRoom(trail.clientWidth));
    watch.observe(trail);
    return () => watch.disconnect();
  }, [trail]);
  useLayoutEffect(() => setSkip(0), [path, room, status]);
  useLayoutEffect(() => {
    const node = trail;
    if (node !== null && node.scrollWidth > node.clientWidth + 1 && skip < parts.length - 1) {
      setSkip(skip + 1);
    }
  });
  const duplicated = new Set(["file.open", "file.copy-link", "file.copy-path"]);
  const rest = entry === null ? [] : actionsFor(entry, "header").filter((one) => one === "separator" || !duplicated.has(one.id));
  const actions: ActionList = [
    ...extra,
    ...(extra.length > 0 ? ["separator" as const] : []),
    { id: "ide.reveal", label: "Reveal in file tree", icon: "folder", shortcut: "mod+shift+e", run: () => void runMenuAction("file.reveal") },
    { id: "ide.copy-path", label: "Copy path", icon: "copy", shortcut: "mod+shift+c", run: () => void runMenuAction("tab.copyLink") },
    { id: "ide.copy-link", label: "Copy file link", icon: "link", quick: true, shortcut: "mod+alt+c", run: () => void runMenuAction("file.copyLink") },
    { id: "ide.search", label: "Search in files", icon: "search", shortcut: "mod+alt+f", run: () => void runMenuAction("file.searchInFiles") },
    "separator",
    ...rest,
  ];
  const branch = git === null ? null : branchWords(git);
  const dirty = git !== null && git.files.size > 0;
  return (
    <>
      <StageLeft>
        <IconButton icon="back" label="Back" shortcut="mod+[" disabled={!session.canBack} onClick={() => void session.go(-1)} />
        <IconButton icon="chevron" label="Forward" shortcut="mod+]" disabled={!session.canForward} onClick={() => void session.go(1)} />
      </StageLeft>
      <StageDisplay>
        {renaming !== null ? (
          <span className="flex min-w-0 flex-1 items-center">
            {parts.slice(0, -1).map((part) => (
              <span key={part.path} className="cmd-disp__crumb whitespace-nowrap">
                {part.name}
                <span aria-hidden className="cmd-disp__slash">/</span>
              </span>
            ))}
            <InlineName value={renaming.name} label={renaming.kind === "folder" ? "Folder name" : "File name"} select={renaming.kind === "folder" ? "all" : "stem"} validate={(typed) => (typed.includes("/") ? "A name can’t contain a slash." : null)} onSubmit={naming.submit} onCancel={naming.cancel} className="font-semibold" />
          </span>
        ) : (
          <nav ref={setTrail} aria-label="Path" title={`Go to a file or folder (${shortcutLabel("mod+shift+p")})`} className="flex min-w-0 flex-1 items-baseline overflow-hidden whitespace-nowrap">
            {skip > 0 ? (
              <span aria-hidden title={parts.slice(0, skip).map((part) => part.name).join("/")} className="cmd-disp__crumb">
                …<span className="cmd-disp__slash">/</span>
              </span>
            ) : null}
            {parts.map((part, index) =>
              index < skip ? null : index === parts.length - 1 ? (
                <span key={part.path} className={`cmd-disp__strong ${session.landed === path ? "landed rounded-[6px] px-1 -mx-1" : ""}`} title={part.path}>
                  {part.name}
                </span>
              ) : (
                <span key={part.path} className="flex-none">
                  <button type="button" data-crumb onClick={() => session.look(part.path)} title={part.path} className="cmd-disp__crumb">
                    {part.name}
                  </button>
                  <span aria-hidden className="cmd-disp__slash">/</span>
                </span>
              ),
            )}
          </nav>
        )}
      </StageDisplay>
      <StageRight>
        {lead === undefined ? null : <span className="flex flex-none items-center px-1">{lead}</span>}
        {status === undefined ? <span className="file-head__facts">{facts}</span> : <span className="file-head__status">{status}</span>}
        {branch === null ? null : (
          <button
            type="button"
            className="file-head__branch"
            title={branchAt === null ? branch.tip : undefined}
            aria-haspopup="dialog"
            aria-expanded={branchAt !== null}
            onPointerDown={() => (branchWasOpen.current = branchAt !== null)}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setBranchAt(branchWasOpen.current ? null : { x: box.left + box.width / 2, y: box.bottom, radius: 0 });
              branchWasOpen.current = false;
            }}
          >
            {dirty ? <span aria-hidden className="file-head__dirty" /> : null}
            <span className="min-w-0 truncate">{branch.short}</span>
          </button>
        )}
        <IconButton icon="dots" label="File menu" iconSize={20} className="more-btn" disabled={entry === null} onClick={(event) => setMenu(event.currentTarget.getBoundingClientRect())} />
      </StageRight>
      {git === null ? null : (
        <BranchPanel
          git={git}
          anchor={branchAt}
          onOpen={(to) => session.look(to)}
          branches={branches.data}
          onSwitch={async (branch, remote) => {
            await nas.gitSwitch(git.root, branch, remote);
            // The box says so too (git_changed); this is for the moment before it does.
            await queryClient.invalidateQueries({ queryKey: GIT_KEY });
          }}
          onClose={() => setBranchAt(null)}
        />
      )}
      <AnchoredMenu actions={entry === null ? [] : actions} anchor={menu} onClose={() => setMenu(null)} width={250} />
    </>
  );
}
