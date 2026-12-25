import { useState, useSyncExternalStore, type ReactNode } from "react";
import { nas } from "../../../../shared/api";
import { ApiError } from "../../../../shared/api/errors";
import { listFolder } from "../completion/listing";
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

/** The path as it is typed over: the root's name, then the way down from it (`thaali/src/App.tsx`). */
export function pathText(root: string, path: string): string {
  return crumbs(root, path).map((part) => part.name).join("/");
}

/** Where typed text leads, as an absolute path under `root`, or why it cannot: it starts at the root's name or is relative to the root, an absolute path must lie under the root, and `..` never climbs. */
export function typedPath(root: string, typed: string): { path: string } | { reason: string } {
  const text = typed.trim();
  const name = baseName(root);
  if (text.startsWith("/")) {
    const clean = `/${text.split("/").filter(Boolean).join("/")}`;
    return clean === root || clean.startsWith(`${root}/`) ? { path: clean } : { reason: `Only places inside ${name}` };
  }
  const parts = text.split("/").filter((part) => part !== "" && part !== ".");
  if (parts.includes("..")) {
    return { reason: `A path can’t step above ${name}` };
  }
  const down = parts[0] === name ? parts.slice(1) : parts;
  return { path: down.length === 0 ? root : `${root}/${down.join("/")}` };
}

/** Tab on a typed path: the last part grows to the longest start the folders there share, with a slash once only one is left. */
export async function completeTyped(root: string, typed: string): Promise<string | null> {
  const cut = typed.lastIndexOf("/");
  const head = cut < 0 ? "" : typed.slice(0, cut + 1);
  const part = typed.slice(cut + 1);
  const into = typedPath(root, head === "" ? "" : head);
  if ("reason" in into || (head === "" && part === baseName(root))) {
    return head === "" && part === baseName(root) ? `${part}/` : null;
  }
  const folders = (await listFolder(into.path)).filter((entry) => entry.kind === "folder" && entry.name.startsWith(part)).map((entry) => entry.name);
  if (folders.length === 0) {
    return null;
  }
  if (folders.length === 1) {
    return `${head}${folders[0]}/`;
  }
  let shared = folders[0]!;
  for (const name of folders) {
    while (!name.startsWith(shared)) shared = shared.slice(0, -1);
  }
  return `${head}${shared}`;
}

/** The stage's one line of heading, drawn like the browser tab's toolbar: the file tree toggle and Go to File as icon buttons, the path from the root as links (folders muted, the shown name in ink; a folder goes there, the shown name or the empty end of the line turns the whole path into text typed over in place, Enter going where it leads), what the file is doing, then copy path and the ellipsis menu. `extra` is the shown document's own part of that menu. */
export function Header({ path, entry, status, controls, extra = [] }: HeaderProps) {
  const { session, railOpen, toggleRail, actionsFor, naming, git } = useIde();
  useSyncExternalStore(session.subscribe, session.snapshot);
  const renaming = session.naming?.kind === "rename" && session.naming.at === "header" && session.naming.entry.path === path ? session.naming.entry : null;
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [typing, setTyping] = useState(false);
  const go = async (typed: string) => {
    const to = typedPath(session.root, typed);
    if ("reason" in to) {
      throw new Error(to.reason);
    }
    await nas.statFile(to.path).catch((failure: unknown) => {
      throw failure instanceof ApiError && failure.status === 404 ? new Error("Nothing is there") : failure;
    });
    setTyping(false);
    session.show(to.path);
  };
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
      <nav
        aria-label="Path"
        className={`mx-2 flex min-w-0 flex-1 items-baseline gap-2 self-stretch text-[13px] ${typing || renaming !== null ? "" : "cursor-text"}`}
        onClick={(event) => {
          if (event.target === event.currentTarget && renaming === null) setTyping(true);
        }}
      >
        {typing && renaming === null ? (
          <span className="flex min-w-0 flex-1 items-center self-center" style={{ height: 26 }}>
            <InlineName value={pathText(session.root, path)} label="Go to path" maxLength={4096} onSubmit={go} onCancel={() => setTyping(false)} complete={(typed) => completeTyped(session.root, typed).catch(() => null)} className="text-ink" />
          </span>
        ) : (
        <span className="flex min-w-0 items-baseline self-center overflow-hidden">
          {parts.map((part, index) =>
            index === parts.length - 1 && renaming !== null ? (
              <span key={part.path} className="flex w-[min(320px,40vw)] min-w-0 flex-none items-center self-center" style={{ height: 26 }}>
                <InlineName value={renaming.name} label={renaming.kind === "folder" ? "Folder name" : "File name"} select={renaming.kind === "folder" ? "all" : "stem"} validate={(typed) => (typed.includes("/") ? "A name can’t contain a slash." : null)} onSubmit={naming.submit} onCancel={naming.cancel} className="font-semibold" />
              </span>
            ) : index === parts.length - 1 ? (
              <button key={part.path} type="button" aria-label={`${part.name}: type a path`} onClick={() => setTyping(true)} className={`cursor-text font-semibold whitespace-nowrap text-ink ${session.landed === path ? "landed rounded-[6px] px-1 -mx-1" : ""}`} title={part.path}>
                {part.name}
              </button>
            ) : (
              <button key={part.path} type="button" onClick={() => session.show(part.path)} title={part.path} className="ui-trans flex-none whitespace-nowrap text-ink-faint hover:text-ink-muted focus-visible:text-ink-muted">
                {part.name}
                <span aria-hidden className="px-[3px] text-ink-ghost">/</span>
              </button>
            ),
          )}
        </span>
        )}
        {typing || (status === undefined && git === null) ? null : (
          <span className="flex-none self-center text-[12.5px] whitespace-nowrap text-ink-muted">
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
