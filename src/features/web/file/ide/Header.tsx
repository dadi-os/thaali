import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { InlineName } from "../../../../shared/ui/InlineName";
import { baseName, parentPath } from "../../../../shared/lib/content/fileLink";
import { AnchoredMenu } from "../../../../shared/overlay/AnchoredMenu";
import { runMenuAction, useMenuAction } from "../../../../shared/desktop/menu";
import type { ActionList } from "../../../../shared/interaction/actions";
import { MENU } from "../../../../shared/motion";
import { IconButton } from "../../../../shared/ui/Button";
import { Icon } from "../../../../shared/ui/Icon";
import type { NasFileEntry } from "../../../../types/nas";
import { useOpenFile } from "../useOpenFile";
import type { GitIndex } from "../git/status";
import { useIde } from "./context";
import { usePlaceFinder } from "./Finder";

/** Props of {@link Header}. */
export type HeaderProps = {
  /** What the stage shows: a file or a folder of the tree's root. */
  path: string;
  /** The entry, for the actions menu; null while it is not known (loading, gone). */
  entry: NasFileEntry | null;
  /** What the file is doing now: Editing, Saving, who changed it. Shown first among the facts. */
  status?: ReactNode;
  /** The quiet facts of what is shown: a folder's item count, a file's kind and size. */
  facts?: ReactNode;
  /** More about the facts, said on hover (a text file's line count). */
  factsTip?: string;
  /** The shown document's own entries of the ellipsis menu, above the common ones. */
  extra?: ActionList;
};

/** The folders from the root down to `path`, each with its path: the address's links. */
export function crumbs(root: string, path: string): Array<{ name: string; path: string }> {
  const out = [{ name: baseName(root), path: root }];
  if (path !== root && path.startsWith(`${root}/`)) {
    let at = root;
    for (const part of path.slice(root.length + 1).split("/")) {
      at = `${at}/${part}`;
      out.push({ name: part, path: at });
    }
  }
  return out;
}

/** The address as it is typed over: the root's name, then the way down from it (`thaali/src/App.tsx`). */
export function pathText(root: string, path: string): string {
  return crumbs(root, path).map((part) => part.name).join("/");
}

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
 * The file tab's heading, the same in a folder and in a file so nothing moves between them: the file tree toggle; the
 * address, a search bar that reads as where you are (each folder in it goes there) and turns into the finder when pressed
 * anywhere else or on ⌘O (typed over in place, matches hanging under it); then, at the right, the quiet facts of what is
 * shown, the branch, copy path and the ellipsis menu. Only the facts change from a folder to a file. In a narrow tab the
 * facts give way first, then the branch, then the bar's hint.
 */
export function Header({ path, entry, status, facts, factsTip, extra = [] }: HeaderProps) {
  const { session, railOpen, toggleRail, actionsFor, naming, git } = useIde();
  useSyncExternalStore(session.subscribe, session.snapshot);
  const openBox = useOpenFile();
  const renaming = session.naming?.kind === "rename" && session.naming.at === "header" && session.naming.entry.path === path ? session.naming.entry : null;
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const parts = crumbs(session.root, path);
  const address = pathText(session.root, path);
  const scope = entry?.kind === "folder" || entry === null ? path : parentPath(path);
  const open = () => {
    if (renaming === null) {
      setQuery("");
      setFinding(true);
    }
  };
  const close = () => setFinding(false);
  const bar = useRef<HTMLDivElement>(null);
  const trail = useRef<HTMLElement>(null);
  // The address is cut from the left: whole folders give way to an ellipsis, nearest the root first, until it fits.
  const [skip, setSkip] = useState(0);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const node = bar.current;
    if (node === null) return undefined;
    const watch = new ResizeObserver(() => setRoom(node.clientWidth));
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => setSkip(0), [path, room]);
  useLayoutEffect(() => {
    const node = trail.current;
    if (node !== null && node.scrollWidth > node.clientWidth + 1 && skip < parts.length - 1) {
      setSkip(skip + 1);
    }
    // The hint only takes the room the address leaves, and goes when that is too little to read.
    const hint = bar.current?.querySelector<HTMLElement>(".file-address__hint");
    if (hint) hint.style.visibility = hint.clientWidth < 96 ? "hidden" : "";
  });
  const [under, setUnder] = useState({ left: 0, width: 0 });
  useLayoutEffect(() => {
    if (finding && bar.current !== null) {
      setUnder({ left: bar.current.offsetLeft, width: bar.current.offsetWidth });
    }
  }, [finding]);
  useMenuAction("file.quickOpen", open);
  const finder = usePlaceFinder({
    root: session.root,
    scope: scope.startsWith(session.root) ? scope : session.root,
    recent: session.recent(),
    query: finding ? query : "",
    onChoose: (to, folder, background) => {
      if (background) {
        void openBox(to, folder, { background: true });
      } else {
        close();
        session.show(to);
      }
    },
  });
  const duplicated = new Set(["file.open", "file.copy-link", "file.copy-path"]);
  const rest = entry === null ? [] : actionsFor(entry, "header").filter((one) => one === "separator" || !duplicated.has(one.id));
  const actions: ActionList = [
    ...extra,
    ...(extra.length > 0 ? ["separator" as const] : []),
    { id: "ide.reveal", label: "Reveal in file tree", icon: "folder", shortcut: "mod+shift+e", run: () => void runMenuAction("file.reveal") },
    { id: "ide.copy-link", label: "Copy file link", icon: "link", shortcut: "mod+alt+c", run: () => void runMenuAction("file.copyLink") },
    { id: "ide.search", label: "Search in files", icon: "search", shortcut: "mod+alt+f", run: () => void runMenuAction("file.searchInFiles") },
    "separator",
    ...rest,
  ];
  const branch = git === null ? null : branchWords(git);
  const dirty = git !== null && git.files.size > 0;
  return (
    <div className="file-head relative z-20 flex-none">
      <header className="flex h-12 items-center gap-1.5 border-b border-rule px-2">
        <IconButton icon="folder" label={railOpen ? "Hide file tree (⌘B)" : "Show file tree (⌘B)"} selected={railOpen} onClick={toggleRail} />
        <div
          ref={bar}
          role="search"
          aria-label="Find a file or folder"
          data-open={finding ? "" : undefined}
          className="search-field search-field--compact file-address"
          onClick={(event) => {
            if (!finding && (event.target as Element).closest("[data-crumb]") === null) open();
          }}
        >
          <Icon name="search" size={14} />
          {finding ? (
            <InlineName
              value={address}
              label="Find a file or folder"
              maxLength={4096}
              onType={(text) => setQuery(text === address ? "" : text)}
              onSubmit={close}
              onCancel={close}
              keys={finder.onKeyDown}
              inputProps={{ role: "combobox", "aria-expanded": true, "aria-controls": "place-finder" }}
              className="text-[13px] text-ink"
            />
          ) : renaming !== null ? (
            <span className="flex min-w-0 flex-1 items-center gap-0 text-[13px]">
              {parts.slice(0, -1).map((part) => (
                <span key={part.path} className="flex-none whitespace-nowrap text-ink-faint">
                  {part.name}
                  <span aria-hidden className="px-[3px] text-ink-ghost">/</span>
                </span>
              ))}
              <InlineName value={renaming.name} label={renaming.kind === "folder" ? "Folder name" : "File name"} select={renaming.kind === "folder" ? "all" : "stem"} validate={(typed) => (typed.includes("/") ? "A name can’t contain a slash." : null)} onSubmit={naming.submit} onCancel={naming.cancel} className="font-semibold" />
            </span>
          ) : (
            <>
              <nav ref={trail} aria-label="Path" className="file-address__path">
                {skip > 0 ? (
                  <span aria-hidden title={parts.slice(0, skip).map((part) => part.name).join("/")} className="text-ink-faint">
                    …<span className="px-[3px] text-ink-ghost">/</span>
                  </span>
                ) : null}
                  {parts.map((part, index) => index < skip ? null :
                    index === parts.length - 1 ? (
                      <span key={part.path} className={`font-semibold text-ink ${session.landed === path ? "landed rounded-[6px] px-1 -mx-1" : ""}`} title={part.path}>
                        {part.name}
                      </span>
                    ) : (
                      <span key={part.path}>
                        <button type="button" data-crumb onClick={() => session.show(part.path)} title={part.path} className="ui-trans text-ink-faint hover:text-ink focus-visible:text-ink">
                          {part.name}
                        </button>
                        <span aria-hidden className="px-[3px] text-ink-ghost">/</span>
                      </span>
                    ),
                  )}
              </nav>
              <span aria-hidden className="file-address__hint">Search files and folders</span>
              <span aria-hidden className="dkbd file-address__key">⌘O</span>
            </>
          )}
        </div>
        <span className="file-head__facts" title={factsTip}>
          {status === undefined ? null : <span className="text-ink-muted">{status}</span>}
          {facts}
        </span>
        {branch === null ? null : (
          <span className="file-head__branch" title={branch.tip}>
            {dirty ? <span aria-hidden className="file-head__dirty" /> : null}
            {branch.short}
          </span>
        )}
        <IconButton icon="copy" label="Copy path (⇧⌘C)" onClick={() => void runMenuAction("tab.copyLink")} />
        <IconButton icon="dots" label="File menu" iconSize={20} className="more-btn" disabled={entry === null} onClick={(event) => setMenu(event.currentTarget.getBoundingClientRect())} />
        <AnchoredMenu actions={entry === null ? [] : actions} anchor={menu} onClose={() => setMenu(null)} width={250} />
      </header>
      <AnimatePresence>
        {finding ? (
          <motion.div key="finder" {...MENU} style={{ transformOrigin: "top left", left: under.left, width: under.width }} className="file-finder">
            {finder.list}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
