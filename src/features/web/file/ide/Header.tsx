import { useState, useSyncExternalStore, type ReactNode } from "react";
import { InlineName } from "../../../../shared/ui/InlineName";
import { baseName } from "../../../../shared/lib/content/fileLink";
import { AnchoredMenu } from "../../../../shared/overlay/AnchoredMenu";
import { runMenuAction } from "../../../../shared/desktop/menu";
import type { ActionList } from "../../../../shared/interaction/actions";
import { IconButton } from "../../../../shared/ui/Button";
import type { NasFileEntry } from "../../../../types/nas";
import { useIde } from "./context";

/** Props of {@link Header}. */
export type HeaderProps = {
  /** What the stage shows: a file or a folder of the tree's root. */
  path: string;
  /** The entry, for the actions menu; null while it is not known (loading, gone). */
  entry: NasFileEntry | null;
  /** What the file is doing now: Unsaved, Saving, who changed it. */
  status?: ReactNode;
  /** A control that sits before the buttons, such as a folder's filter. */
  controls?: ReactNode;
  /** The shown document's own entries of the ellipsis menu, above the common ones. */
  extra?: ActionList;
};

/** The folders from the root down to `path`, each with its path: the breadcrumb's links. */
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

/** The stage's one line of heading, drawn like the browser tab's toolbar: the file tree toggle and Go to File as icon buttons, the path from the root as links (folders muted, the shown name in ink), what the file is doing, then copy path and the ellipsis menu. `extra` is the shown document's own part of that menu. */
export function Header({ path, entry, status, controls, extra = [] }: HeaderProps) {
  const { session, railOpen, toggleRail, actionsFor, naming, git } = useIde();
  useSyncExternalStore(session.subscribe, session.snapshot);
  const renaming = session.naming?.kind === "rename" && session.naming.at === "header" && session.naming.entry.path === path ? session.naming.entry : null;
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const parts = crumbs(session.root, path);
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
  return (
    <header className="flex h-11 flex-none items-center gap-0.5 border-b border-rule px-2">
      <IconButton icon="folder" label={railOpen ? "Hide file tree (⌘B)" : "Show file tree (⌘B)"} selected={railOpen} onClick={toggleRail} />
      <IconButton icon="search" label="Go to file (⌘O)" onClick={() => void runMenuAction("file.quickOpen")} />
      <nav aria-label="Path" className="mx-2 flex min-w-0 flex-1 items-baseline gap-2 text-[13px]">
        <span className="flex min-w-0 items-baseline overflow-hidden">
          {parts.map((part, index) =>
            index === parts.length - 1 && renaming !== null ? (
              <span key={part.path} className="flex w-[min(320px,40vw)] min-w-0 flex-none items-center self-center" style={{ height: 26 }}>
                <InlineName value={renaming.name} label={renaming.kind === "folder" ? "Folder name" : "File name"} select={renaming.kind === "folder" ? "all" : "stem"} validate={(typed) => (typed.includes("/") ? "A name can’t contain a slash." : null)} onSubmit={naming.submit} onCancel={naming.cancel} className="font-semibold" />
              </span>
            ) : index === parts.length - 1 ? (
              <span key={part.path} data-selectable className={`font-semibold whitespace-nowrap text-ink ${session.landed === path ? "landed rounded-[6px] px-1 -mx-1" : ""}`} title={part.path}>
                {part.name}
              </span>
            ) : (
              <button key={part.path} type="button" onClick={() => session.show(part.path)} title={part.path} className="ui-trans flex-none whitespace-nowrap text-ink-faint hover:text-ink-muted focus-visible:text-ink-muted">
                {part.name}
                <span aria-hidden className="px-[3px] text-ink-ghost">/</span>
              </button>
            ),
          )}
        </span>
        {status === undefined && git === null ? null : (
          <span className="flex-none text-[12.5px] whitespace-nowrap text-ink-muted">
            {status}
            {git === null ? null : <span title={git.detached ? "Detached HEAD" : `On branch ${git.branch}`} className={status === undefined ? "text-ink-faint" : "ml-2 text-ink-faint"}>{git.detached ? "detached" : git.branch}</span>}
          </span>
        )}
      </nav>
      {controls}
      <IconButton icon="copy" label="Copy path (⇧⌘C)" onClick={() => void runMenuAction("tab.copyLink")} />
      <IconButton icon="dots" label="File menu" iconSize={20} className="more-btn" disabled={entry === null} onClick={(event) => setMenu(event.currentTarget.getBoundingClientRect())} />
      <AnchoredMenu actions={entry === null ? [] : actions} anchor={menu} onClose={() => setMenu(null)} width={250} />
    </header>
  );
}
