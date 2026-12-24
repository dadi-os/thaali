import type { ReactNode } from "react";
import { baseName, parentPath } from "../../../shared/lib/content/fileLink";
import { Tooltip } from "../../../shared/overlay/Tooltip";

/** Props of {@link Header}. */
export type HeaderProps = {
  path: string;
  /** Opens a folder of the path as a tab: the path's folders are links, so a file is one click from its neighbours. */
  onFolder: (path: string) => void;
  /** What the file is doing now: Unsaved, Saving, who changed it. */
  status?: ReactNode;
  /** The mode switch and the actions menu. */
  children?: ReactNode;
};

/** The folders above `path` inside the home, outermost first, each with its path. */
function folders(path: string): Array<{ name: string; path: string }> {
  const out: Array<{ name: string; path: string }> = [];
  for (let at = parentPath(path); at !== path && out.every((one) => one.path !== at); at = parentPath(at)) {
    out.unshift({ name: baseName(at), path: at });
  }
  return out;
}

/** The tab's one line of heading: the path as typography (folders muted and pressable, the name in ink), the file's status after it, and the controls at the end. */
export function Header({ path, onFolder, status, children }: HeaderProps) {
  const above = folders(path).slice(1);
  return (
    <header className="flex h-11 flex-none items-center gap-3 border-b border-rule pr-3 pl-4">
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        <nav aria-label="Path" className="flex min-w-0 items-baseline text-[13px]">
          <span className="flex min-w-0 flex-shrink items-baseline overflow-hidden">
            {above.map((folder) => (
              <Tooltip key={folder.path} content={folder.path}>
                <button type="button" onClick={() => onFolder(folder.path)} className="ui-trans flex-none whitespace-nowrap text-ink-faint hover:text-ink-muted focus-visible:text-ink-muted">
                  {folder.name}
                  <span aria-hidden className="px-[3px] text-ink-ghost">/</span>
                </button>
              </Tooltip>
            ))}
          </span>
          <span data-selectable className="flex-none font-semibold whitespace-nowrap text-ink" title={baseName(path)}>
            {baseName(path)}
          </span>
        </nav>
        {status === undefined ? null : <span className="flex-none text-[12.5px] whitespace-nowrap text-ink-muted">{status}</span>}
      </div>
      {children === undefined ? null : <div className="flex flex-none items-center gap-2">{children}</div>}
    </header>
  );
}
