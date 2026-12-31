import { AnimatePresence, motion, useIsPresent } from "motion/react";
import { Fragment, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { useSize } from "../../hooks/useSize";
import { ROW } from "../../motion";
import { Icon } from "../../ui/Icon";
import { guidesOf, treeKey, windowOf, type TreeRowData } from "./model";

export { guidesOf, treeKey, treeRows, windowOf, type TreeGuide, type TreeMove, type TreeNode, type TreeRowData, type TreeRowKind } from "./model";

/** How far each level steps in, in px. */
const INDENT = 18;
/** The row's left padding before level 0 (none in an inert summary, which sits flush with its card's own padding). */
const EDGE = 8;
/** The chevron's slot, and the folder glyph's. */
const CHEVRON = 12;
const GLYPH = 14;

type RowAttributes = HTMLAttributes<HTMLDivElement> & { [attribute: `data-${string}`]: string | undefined };

/** Props of {@link Tree}. */
export type TreeProps = {
  /** The rows in reading order, each with its depth; see `treeRows` for nested data. The caller owns what is open and chosen. */
  rows: readonly TreeRowData[];
  /** The tree's accessible name. */
  label: string;
  /** A row's height in px: 28 is the default look, 30 the file tab's tree, 40 a roomy pane. A CSS length (`var(--web-row-h)`) is allowed in a tree that is not virtual. */
  rowHeight?: number | string;
  /** The folder glyph's box in px, which the guide lines are centred on. */
  glyph?: number;
  /** The row's type size, as a class; by default 13px in a condensed tree and 14px otherwise. */
  text?: string;
  /** Rows enter and leave with the shared row motion (not for a virtual tree). */
  animated?: boolean;
  /**
   * `tree` (default): the container is the ARIA tree and owns the keyboard. `rows`: the tree sits inside a list that owns the
   * keyboard and the roles: rows are `listitem` stops of its arrow navigation (`data-nav`), and Enter, Space, Right and Left on a row toggle or activate it.
   */
  semantics?: "tree" | "rows";
  /** Rows that can open show a chevron. Off for a tree that is always open and cannot be changed. */
  chevrons?: boolean;
  /** Draw only the rows in view, for a list of thousands. The tree is then its own scroller and fills its parent. */
  virtual?: boolean;
  /** Not a control: no hover, no focus, no keys. For a read-only summary of a hierarchy. */
  inert?: boolean;
  /** The row to keep in view as it changes (the shown file); the tree scrolls it in without moving the keyboard's place. */
  activeId?: string | null;
  /** A row's chevron, or Right and Left on the keyboard, asked it to open or close. */
  onToggle?: (id: string, open: boolean) => void;
  /** A row was pressed, or Enter or Space was typed on it. */
  onActivate?: (id: string, event: MouseEvent | KeyboardEvent) => void;
  /** Attributes for a row's element: drag and drop hooks, `data-` marks, a context menu's handlers. A row's glyph and name are marked `data-drag-mark` and `data-drag-label`, which a drag carries; a `row` body's frame is `data-drop-frame`, which parts for a landing. */
  rowProps?: (row: TreeRowData) => RowAttributes | undefined;
  /** Attributes for the tree element (a context menu over the whole tree). */
  containerProps?: RowAttributes;
  /** Shown instead of rows when there are none. */
  empty?: ReactNode;
  className?: string;
};

/** A row that only says a folder holds nothing yet (Empty, Listing…) gives up its place on the frame the first real row is drawn, so that row arrives where the words were and nothing below it moves twice. */
function WhilePresent({ children }: { children: ReactNode }) {
  return useIsPresent() ? children : null;
}

/**
 * The one tree of the app: rows with a chevron where they open, a glyph, a name and a trailing slot, nested levels drawn as calm
 * 1 px guide lines (a line down through the siblings, an elbow into each row, as the Chaavi tile does). Rows are data; the tree
 * draws them, owns the keyboard's place and the ARIA tree pattern (`tree` and `treeitem`, `aria-level`, `aria-expanded`,
 * `aria-selected`, `aria-activedescendant`: arrows, Right and Left, Home, End, Enter, Space and type-ahead), and asks the
 * caller for what changes. Loading, empty and failed folders are rows of their own kind, so they nest like any other.
 */
export function Tree({ rows, label, rowHeight = 28, glyph = GLYPH, text: textClass, animated = false, semantics = "tree", chevrons = true, virtual = false, inert = false, activeId = null, onToggle, onActivate, rowProps, containerProps, empty, className = "" }: TreeProps) {
  const uid = useId();
  const [scroller, size] = useSize<HTMLDivElement>();
  const [top, setTop] = useState(0);
  const [place, setPlace] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const typing = useRef({ text: "", at: 0 });
  const guides = useMemo(() => guidesOf(rows), [rows]);
  const domId = (id: string) => `${uid}${id}`;
  const stopAt = (id: string | null) => rows.findIndex((row) => row.id === id && (row.kind ?? "item") === "item");
  const first = rows.findIndex((row) => (row.kind ?? "item") === "item");
  const at = stopAt(place) >= 0 ? stopAt(place) : stopAt(rows.find((row) => row.selected)?.id ?? null) >= 0 ? stopAt(rows.find((row) => row.selected)!.id) : first;
  const placeId = at >= 0 ? rows[at]!.id : null;
  const px = typeof rowHeight === "number" ? rowHeight : 28;
  const height = typeof rowHeight === "number" ? `${rowHeight}px` : rowHeight;
  const { from, to } = virtual ? windowOf(top, size.height, px, rows.length) : { from: 0, to: rows.length };

  const reveal = (id: string | null) => {
    const view = scroller.current;
    const index = rows.findIndex((row) => row.id === id);
    if (id === null || index < 0 || view === null) {
      return;
    }
    if (virtual) {
      const edge = index * px;
      if (edge < view.scrollTop) {
        view.scrollTop = edge;
      } else if (edge + px > view.scrollTop + view.clientHeight) {
        view.scrollTop = edge + px - view.clientHeight;
      }
    } else {
      view.querySelector<HTMLElement>(`[id="${domId(id)}"]`)?.scrollIntoView({ block: "nearest" });
    }
  };

  useEffect(() => {
    setPlace(null);
    reveal(activeId);
    // The tree follows what is shown, not every rebuild of its rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const keys = (event: KeyboardEvent) => {
    if (inert || semantics === "rows" || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    let typed = "";
    if (event.key.length === 1 && event.key !== " ") {
      const now = Date.now();
      typing.current = { text: now - typing.current.at < 700 ? typing.current.text + event.key : event.key, at: now };
      typed = typing.current.text;
    }
    const move = treeKey(rows, at < 0 ? first : at, event.key, typed);
    if (move === null) {
      return;
    }
    event.preventDefault();
    const row = rows[move.index]!;
    if (move.toggle !== undefined) {
      onToggle?.(move.toggle.id, move.toggle.open);
    }
    if (move.activate === true) {
      onActivate?.(row.id, event);
    }
    setPlace(row.id);
    reveal(row.id);
  };

  const press = (row: TreeRowData, event: MouseEvent) => {
    setPlace(row.id);
    onActivate?.(row.id, event);
  };

  const text = textClass ?? (px <= 24 ? "text-[13px]" : "text-[14px]");
  const edge = inert ? 0 : EDGE;
  const level = (row: TreeRowData) => edge + row.depth * INDENT;
  const anchor = (depth: number) => edge + depth * INDENT + (chevrons ? CHEVRON / 2 : glyph / 2);
  const middle = `calc(${height} / 2)`;

  const lines = (row: TreeRowData, index: number) => {
    const { ends, parent } = guides[index]!;
    const kept = row.depth;
    const through = ends.slice(1, kept).map((last, k) => (last ? null : <span key={k} className="tree-guide absolute top-0 bottom-0 w-px bg-rule" style={{ left: anchor(k) }} />));
    return (
      <>
        {through}
        {kept > 0 ? (
          <>
            <span
              className="tree-elbow absolute top-0 border-b border-l border-rule"
              style={{ left: anchor(kept - 1), width: level(row) - 2 - anchor(kept - 1), height: middle, borderBottomLeftRadius: 6 }}
            />
            {ends[kept] ? null : <span className="tree-guide absolute top-0 bottom-0 w-px bg-rule" style={{ left: anchor(kept - 1) }} />}
          </>
        ) : null}
        {parent && row.open !== false ? <span className="tree-guide absolute bottom-0 w-px bg-rule" style={{ left: anchor(kept), top: `calc(${height} / 2 + ${glyph / 2 + 1}px)` }} /> : null}
      </>
    );
  };

  if (rows.length === 0 && empty !== undefined) {
    return <div className={className}>{empty}</div>;
  }

  const wrap = (key: string, node: ReactNode, placeholder = false) => (animated ? <motion.div key={key} {...ROW}>{placeholder ? <WhilePresent>{node}</WhilePresent> : node}</motion.div> : <Fragment key={key}>{node}</Fragment>);
  const listed = semantics === "rows";

  const draw = (row: TreeRowData, index: number) => {
    const kind = row.kind ?? "item";
    const frame: CSSProperties = { height, paddingLeft: level(row), ...(virtual ? { position: "absolute", top: index * px, left: 0, right: 0 } : null) };
    const common = `relative flex min-w-0 flex-none items-center ${inert ? "" : "pr-2"} ${text}`;
    if (kind === "row") {
      return wrap(
        `row:${row.id}`,
        <div role="none" data-drop-frame="" style={{ ...frame, paddingLeft: row.depth * INDENT }} className="relative flex min-w-0 flex-none items-center">
          {lines(row, index)}
          <div className="relative min-w-0 flex-1">{row.body}</div>
        </div>,
      );
    }
    if (kind !== "item") {
      const pad = { ...frame, paddingLeft: level(row) + (chevrons ? CHEVRON + 4 : 0) };
      return wrap(
        `${kind}:${row.id}`,
        <div role="none" {...row.props} style={pad} className={`${common} ${kind === "error" ? "text-error" : "text-ink-ghost"} ${kind === "custom" ? "" : "text-[12px]"}`}>
          {lines(row, index)}
          {kind === "loading" ? <span className="relative">Listing…</span> : null}
          {kind === "empty" ? <span className="relative">Empty</span> : null}
          {kind === "error" ? (
            <button type="button" onClick={row.onRetry} className="relative text-left">
              Couldn’t list this · Retry
            </button>
          ) : null}
          {kind === "custom" ? <div className="relative min-w-0 flex-1">{row.body}</div> : null}
        </div>,
        kind === "loading" || kind === "empty",
      );
    }
    const extra = row.props === undefined ? rowProps?.(row) : { ...rowProps?.(row), ...row.props };
    const hot = row.hot === true;
    const here = focused && !inert && !listed && placeId === row.id;
    const toggles = (event: MouseEvent) => {
      event.stopPropagation();
      setPlace(row.id);
      onToggle?.(row.id, row.open !== true);
    };
    const rowKeys = (event: KeyboardEvent<HTMLDivElement>) => {
      extra?.onKeyDown?.(event);
      if (!listed || event.defaultPrevented || event.target !== event.currentTarget) {
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onActivate?.(row.id, event);
      } else if (row.expandable === true && ((event.key === "ArrowRight" && row.open !== true) || (event.key === "ArrowLeft" && row.open === true))) {
        event.preventDefault();
        onToggle?.(row.id, event.key === "ArrowRight");
      }
    };
    return wrap(
      row.id,
      <div
        {...extra}
        id={listed ? undefined : domId(row.id)}
        role={listed ? "listitem" : "treeitem"}
        tabIndex={listed ? 0 : undefined}
        data-nav={listed ? "" : undefined}
        aria-level={listed ? undefined : row.depth + 1}
        aria-expanded={row.expandable === true ? row.open === true : undefined}
        aria-selected={listed ? undefined : row.selected === true}
        aria-current={listed && row.selected === true ? "true" : undefined}
        data-tree-id={row.id}
        style={{ ...frame, ...(hot ? { background: "var(--sage-active)", boxShadow: "0 0 0 3px var(--sage-faint)" } : null), ...extra?.style }}
        onClick={inert ? undefined : (event) => { extra?.onClick?.(event); press(row, event); }}
        onKeyDown={rowKeys}
        className={`${common} ui-trans gap-2 rounded-[8px] ${inert ? "" : "cursor-default ui-hover-fill"} ${row.selected === true ? "hl-on" : ""} ${here ? "shadow-[inset_0_0_0_2px_var(--sage-line)]" : ""} ${extra?.className ?? ""}`}
      >
        {lines(row, index)}
        {chevrons ? (
          <span
            aria-hidden
            onClick={row.expandable === true && !inert ? toggles : undefined}
            className={`relative flex flex-none items-center justify-center text-ink-ghost ${row.expandable === true ? "hover:text-ink" : "invisible"}`}
            style={{ width: CHEVRON, height }}
          >
            <span className="flex transition-transform duration-[var(--fast)]" style={{ rotate: row.open === true ? "90deg" : "0deg" }}>
              <Icon name="chevron" size={CHEVRON} />
            </span>
          </span>
        ) : null}
        {row.icon === undefined ? null : <span data-drag-mark="" className={`relative flex flex-none items-center justify-center ${row.selected === true ? "text-sage-text" : "text-ink-muted"}`} style={{ width: glyph, height: glyph }}>{row.icon}</span>}
        <span data-drag-label="" className={`relative min-w-0 flex-1 truncate ${row.muted === true ? "text-ink-muted" : "text-ink"} ${row.selected === true ? "font-semibold" : ""}`} title={typeof row.label === "string" ? row.label : undefined}>
          {row.label}
        </span>
        {row.trailing === undefined ? null : <span className="relative flex flex-none items-center gap-2 text-[13px] text-ink-muted tabular-nums">{row.trailing}</span>}
      </div>,
    );
  };

  const body = rows.slice(from, to).map((row, offset) => draw(row, from + offset));

  return (
    <div
      {...containerProps}
      ref={scroller}
      role={listed ? undefined : "tree"}
      aria-label={listed ? undefined : label}
      aria-activedescendant={!inert && !listed && placeId !== null ? domId(placeId) : undefined}
      tabIndex={inert || listed ? undefined : 0}
      onKeyDown={keys}
      onFocus={(event) => setFocused(event.target === event.currentTarget)}
      onBlur={() => setFocused(false)}
      onScroll={virtual ? (event) => setTop(event.currentTarget.scrollTop) : undefined}
      className={`${virtual ? "scroll min-h-0 flex-1 overflow-auto" : "flex min-w-0 flex-col"} outline-none ${containerProps?.className ?? ""} ${className}`}
    >
      <div className="relative flex-none" style={virtual ? { height: rows.length * px } : undefined}>
        {animated ? <AnimatePresence initial={false}>{body}</AnimatePresence> : body}
      </div>
    </div>
  );
}
