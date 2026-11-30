import type { KeyboardEvent, RefObject } from "react";
import { motion } from "motion/react";
import { useDismiss } from "../../../shared/interaction/dismiss";
import { RISE } from "../../../shared/motion";
import { IconButton } from "../../../shared/ui/Button";
import { Icon } from "../../../shared/ui/Icon";
import { countLabel, type ThreadSearch } from "./search";

/** The room the bar takes under the thread header, which the messages keep clear while it is open. */
export const SEARCH_BAR_PX = 48;

/** Props of {@link ThreadSearchBar}. */
export type ThreadSearchBarProps = {
  query: string;
  onQuery: (query: string) => void;
  search: ThreadSearch;
  onClose: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
  /** Where the bar sits from the top of the pane, under the header. */
  top: number;
};

/**
 * Search in the open thread, floating under its header in the rail's search-field glass: the words, `N of M` (or No matches,
 * announced politely), older and newer, and close. Enter goes to the next older match and Shift+Enter to the next newer one;
 * Escape or close ends the search through the dismiss stack, so a menu over it closes first.
 */
export function ThreadSearchBar({ query, onQuery, search, onClose, inputRef, top }: ThreadSearchBarProps) {
  useDismiss({ open: true, onDismiss: onClose });
  const label = countLabel(search.index, search.count, query);
  const none = search.count === 0;
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      search.step(event.shiftKey ? 1 : -1);
    }
  };
  return (
    <motion.div {...RISE} className="absolute inset-x-0 z-20 px-3" style={{ top }}>
      <div role="search" className="search-field pr-1">
        <Icon name="search" size={15} />
        <input
          ref={inputRef}
          autoFocus
          type="text"
          className="sfi"
          placeholder="Search this thread"
          aria-label="Search this thread"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <span role="status" aria-live="polite" className={`flex-none text-[12.5px] whitespace-nowrap tabular-nums ${none ? "text-ink-ghost" : "text-ink-muted"}`}>
          {label}
        </span>
        <span className="flex flex-none items-center">
          <IconButton icon="chevDown" label="Older match" size={28} iconSize={14} disabled={none} style={{ transform: "rotate(180deg)" }} onClick={() => search.step(-1)} />
          <IconButton icon="chevDown" label="Newer match" size={28} iconSize={14} disabled={none} onClick={() => search.step(1)} />
          <IconButton icon="close" label="Close search" size={28} iconSize={14} onClick={onClose} />
        </span>
      </div>
    </motion.div>
  );
}
