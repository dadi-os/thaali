import { useEffect, useRef, useState } from "react";
import type { SearchAddon } from "@xterm/addon-search";
import { motion } from "motion/react";
import { FADE } from "../../../shared/motion";

/** Props of {@link Find}. */
export type FindProps = {
  search: SearchAddon;
  /** Leaves the bar; focus returns to the screen. */
  onLeave: () => void;
};

/** The highlight of a match, in the tokens' sage, and of the one the person is on. */
const DECORATIONS = { matchBackground: "#8fa38255", activeMatchBackground: "#8fa382cc", matchOverviewRuler: "#8fa382", activeMatchColorOverviewRuler: "#5c6b52" };

/** Search in the scrollback, over the screen's top right: type to find, Enter for the next match, Shift-Enter for the one before, Escape to leave. */
export function Find({ search, onLeave }: FindProps) {
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ index: number; count: number } | null>(null);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
    const watching = search.onDidChangeResults((found) => setResults({ index: found.resultIndex, count: found.resultCount }));
    return () => {
      watching.dispose();
      search.clearDecorations();
    };
  }, [search]);
  const find = (next: string, backwards: boolean) => {
    if (next === "") {
      search.clearDecorations();
      setResults(null);
    } else if (backwards) {
      search.findPrevious(next, { decorations: DECORATIONS });
    } else {
      search.findNext(next, { decorations: DECORATIONS });
    }
  };
  return (
    <motion.div {...FADE} role="search" className="absolute top-3 right-4 z-[2] flex items-center gap-2.5 rounded-[12px] border border-rule bg-[var(--bone-95)] px-3 py-1.5 shadow-[0_6px_24px_rgba(0,0,0,0.08)] backdrop-blur-md">
      <input
        ref={field}
        aria-label="Find in the terminal"
        autoComplete="off"
        spellCheck={false}
        placeholder="Find"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          find(event.target.value, false);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onLeave();
          } else if (event.key === "Enter") {
            event.preventDefault();
            find(query, event.shiftKey);
          }
        }}
        className="w-44 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-faint"
      />
      <span aria-live="polite" className="min-w-[3.5rem] text-right font-numeric text-[11.5px] text-ink-faint">
        {query === "" ? "" : results === null || results.count === 0 ? "No match" : `${results.index + 1} of ${results.count}`}
      </span>
    </motion.div>
  );
}
