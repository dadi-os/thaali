import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { isMeshOnline, nas } from "../../../../shared/api";
import { useConnection } from "../../../../shared/hooks/useConnection";
import { useSize } from "../../../../shared/hooks/useSize";
import { pressDrag } from "../../../../shared/interaction/drag";
import { useListNav } from "../../../../shared/interaction/useListNav";
import { baseName, fileMarkdownLink } from "../../../../shared/lib/content/fileLink";
import { failureFacts } from "../../../../shared/states/failure";
import type { Session } from "./session";
import { patternOf, resultRows, windowOf } from "./model";

const ROW = 24;
/** The most lines the box is asked for; past it the list says so. */
const LIMIT = 200;

/** Props of {@link Search}. */
export type SearchProps = {
  session: Session;
  /** Escape: back to the tree. */
  onClose: () => void;
};

/**
 * Search across the tree's root (Alt-Cmd-F): the lines that match, grouped under their files, as the box finds them with ripgrep. It is a regular expression when asked, and ignores case unless asked not to.
 * A newer search takes the place of the one in flight (and cancels its request); arrows and Enter walk the lines, and a line opens its file at that line.
 */
export function Search({ session, onClose }: SearchProps) {
  const { state: connection } = useConnection();
  const [text, setText] = useState("");
  const [regex, setRegex] = useState(false);
  const [matchCase, setMatchCase] = useState(false);
  const [pattern, setPattern] = useState("");
  const [scroller, size] = useSize<HTMLDivElement>();
  const [top, setTop] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  useEffect(() => {
    const wait = setTimeout(() => setPattern(patternOf({ text, regex, matchCase })), 220);
    return () => clearTimeout(wait);
  }, [text, regex, matchCase]);
  const found = useQuery({ queryKey: ["nas", "grep", session.root, pattern], queryFn: ({ signal }) => nas.grepFiles(pattern, session.root, LIMIT, signal), enabled: pattern !== "" && isMeshOnline(connection), staleTime: 10_000, retry: false });
  const rows = useMemo(() => resultRows(found.data?.matches ?? []), [found.data]);
  const matches = rows.filter((row) => row.kind === "match");
  const open = (index: number) => {
    const row = matches[index];
    if (row?.kind === "match") {
      session.look(row.path, { line: row.line });
    }
  };
  const nav = useListNav(matches.length, pattern, open);
  const { from, to } = windowOf(top, size.height, ROW, rows.length);
  useEffect(() => {
    const at = rows.findIndex((row) => row.kind === "match" && row.index === nav.active);
    const view = scroller.current;
    if (at >= 0 && view !== null) {
      view.scrollTop = Math.min(Math.max(view.scrollTop, at * ROW + ROW - view.clientHeight), at * ROW);
    }
    // The list follows the keyboard's place only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nav.active]);
  const relative = (path: string) => path.slice(session.root.length + 1);
  const status = !isMeshOnline(connection) ? "dadi is unreachable" : pattern === "" ? "" : found.isError ? failureFacts(found.error).message : found.isFetching && found.data === undefined ? "Searching…" : found.data === undefined ? "" : matches.length === 0 ? "No matches" : found.data.truncated ? `First ${LIMIT} lines of the matches` : `${matches.length.toLocaleString()} lines`;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none flex-col gap-1.5 border-b border-rule px-3 py-2">
        <input
          ref={field}
          role="combobox"
          aria-expanded
          aria-label="Search in files"
          aria-invalid={found.isError}
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              onClose();
              return;
            }
            nav.onKeyDown(event);
          }}
          placeholder="Search text in files"
          className="sfi h-7 rounded-[8px] border border-rule bg-transparent px-2 text-[13px] text-ink outline-none placeholder:text-ink-faint focus:border-sage-line"
        />
        <div className="flex items-center gap-3 text-[11.5px] text-ink-faint">
          <button type="button" aria-pressed={matchCase} onClick={() => setMatchCase(!matchCase)} className="ui-trans hover:text-ink-muted aria-pressed:font-semibold aria-pressed:text-ink">
            Aa
          </button>
          <button type="button" aria-pressed={regex} onClick={() => setRegex(!regex)} className="ui-trans font-mono hover:text-ink-muted aria-pressed:font-semibold aria-pressed:text-ink">
            .*
          </button>
          <span role="status" className={`min-w-0 flex-1 truncate text-right ${found.isError ? "text-error" : ""}`}>
            {status}
          </span>
        </div>
      </div>
      <div ref={scroller} onScroll={(event) => setTop(event.currentTarget.scrollTop)} className="scroll min-h-0 flex-1 overflow-auto">
        <div className="relative" style={{ height: rows.length * ROW }} role="listbox" aria-label="Matching lines">
          {rows.slice(from, to).map((row, offset) => {
            const style = { position: "absolute" as const, top: (from + offset) * ROW, height: ROW, left: 0, right: 0 };
            if (row.kind === "file") {
              return (
                <div key={`file:${row.path}`} style={style} className="flex items-center gap-2 px-3 text-[12px] font-semibold text-ink-muted">
                  <span dir="rtl" className="min-w-0 flex-1 truncate text-left"><bdi>{relative(row.path)}</bdi></span>
                  <span className="font-numeric text-[11px] font-normal text-ink-ghost">{row.count}</span>
                </div>
              );
            }
            return (
              <div
                key={`${row.path}:${row.line}`}
                role="option"
                aria-selected={row.index === nav.active}
                style={style}
                onPointerMove={() => nav.setActive(row.index)}
                onPointerDown={(event) => pressDrag(event, { kind: "link", id: `${row.path}:${row.line}`, label: `${baseName(row.path)}:${row.line}`, link: { label: `${baseName(row.path)}:${row.line}`, markdown: fileMarkdownLink(row.path, false, { from: row.line, to: row.line }) } })}
                onClick={() => open(row.index)}
                className={`flex cursor-default items-center gap-2 pr-3 pl-5 text-[12.5px] ${row.index === nav.active ? "bg-[var(--hl-on)] text-ink" : "text-ink-muted"}`}
              >
                <span className="w-8 flex-none text-right font-numeric text-[11px] text-ink-ghost">{row.line}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{row.text}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
