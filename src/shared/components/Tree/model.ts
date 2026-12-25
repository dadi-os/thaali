import type { HTMLAttributes, ReactNode } from "react";

/** What a {@link TreeRowData} is: a real row, a stand-in for a folder still listing or empty or failed, a caller's own content (a name field) laid out as a row (`custom`), or a caller's own finished row (a tab with its own controls) that the tree only indents and ties to its parent with guide lines (`row`). */
export type TreeRowKind = "item" | "loading" | "empty" | "error" | "custom" | "row";

/** One line of a {@link Tree}, already in reading order: the tree draws what it is given and asks the caller to change it. */
export type TreeRowData = {
  /** Stable and unique in the tree (a path). */
  id: string;
  /** 0 for the top level. */
  depth: number;
  kind?: TreeRowKind;
  /** The row's name; a string also drives type-ahead and the accessible name. */
  label?: ReactNode;
  /** The glyph before the label. */
  icon?: ReactNode;
  /** What closes the row: a count, a git mark, a bar. */
  trailing?: ReactNode;
  /** The row can open; it gets a chevron. */
  expandable?: boolean;
  open?: boolean;
  /** The row is the chosen one (the shown file, the chosen scope). */
  selected?: boolean;
  /** Something is dragged over the row or has just landed on it. */
  hot?: boolean;
  /** Quieter type, for a nested level in a static list. */
  muted?: boolean;
  /** `custom` and `row`: the content of the row. */
  body?: ReactNode;
  /** Attributes for this row's element, besides the tree's `rowProps`: drag and drop marks, key handlers, a class. */
  props?: HTMLAttributes<HTMLDivElement> & { [attribute: `data-${string}`]: string | undefined };
  /** `error`: what happens on Retry. */
  onRetry?: () => void;
};

/** A row's place among its siblings, which the guide lines are drawn from. */
export type TreeGuide = {
  /** `ends[k]` is whether the row's ancestor at depth `k` (itself, for the last entry) is the last of its siblings. */
  ends: boolean[];
  /** The row has rows nested under it right below. */
  parent: boolean;
};

/** The guides of each row: who is last among their siblings at every level, and who has rows beneath. */
export function guidesOf(rows: readonly Pick<TreeRowData, "depth">[]): TreeGuide[] {
  const last: boolean[] = new Array(rows.length);
  const later: boolean[] = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const depth = rows[i]!.depth;
    later.length = depth + 1;
    last[i] = later[depth] !== true;
    later[depth] = true;
  }
  const chain: boolean[] = [];
  return rows.map((row, i) => {
    chain.length = row.depth;
    chain.push(last[i]!);
    return { ends: [...chain], parent: (rows[i + 1]?.depth ?? 0) > row.depth };
  });
}

/** A static or already loaded node, for {@link treeRows}. */
export type TreeNode = Omit<TreeRowData, "depth" | "open" | "expandable" | "kind"> & {
  /** Its rows, shown while it is open. Left out or empty, the node is a leaf. */
  children?: readonly TreeNode[];
};

/** Flattens nested nodes into rows, the children of each node that `isOpen` says is open. */
export function treeRows(nodes: readonly TreeNode[], isOpen: (id: string) => boolean, depth = 0): TreeRowData[] {
  return nodes.flatMap(({ children, ...node }) => {
    const expandable = children !== undefined && children.length > 0;
    const open = expandable && isOpen(node.id);
    return [{ ...node, depth, expandable, open }, ...(open ? treeRows(children!, isOpen, depth + 1) : [])];
  });
}

/** What a key does: where the keyboard's place goes and whether a row opens, closes or is activated. */
export type TreeMove = { index: number; toggle?: { id: string; open: boolean }; activate?: boolean };

/** The ARIA tree keys over rows (only `item` and `custom`-free rows take the place): arrows move, Right opens or steps in, Left closes or steps out, Home and End, Enter and Space activate, and a letter jumps to the next label starting with what is typed. */
export function treeKey(rows: readonly TreeRowData[], at: number, key: string, typed = ""): TreeMove | null {
  const stops = rows.flatMap((row, index) => ((row.kind ?? "item") === "item" ? [index] : []));
  if (stops.length === 0) {
    return null;
  }
  const slot = stops.indexOf(at);
  const row = slot < 0 ? null : rows[at]!;
  switch (key) {
    case "ArrowDown":
      return { index: stops[Math.min(stops.length - 1, slot + 1)]! };
    case "ArrowUp":
      return { index: stops[Math.max(0, slot - 1)]! };
    case "Home":
      return { index: stops[0]! };
    case "End":
      return { index: stops[stops.length - 1]! };
    case "ArrowRight": {
      if (row === null || row.expandable !== true) {
        return null;
      }
      const next = stops[slot + 1];
      return row.open ? (next !== undefined && rows[next]!.depth > row.depth ? { index: next } : null) : { index: at, toggle: { id: row.id, open: true } };
    }
    case "ArrowLeft": {
      if (row === null) {
        return null;
      }
      if (row.open) {
        return { index: at, toggle: { id: row.id, open: false } };
      }
      const above = stops.slice(0, slot).reverse().find((index) => rows[index]!.depth < row.depth);
      return above === undefined ? null : { index: above };
    }
    case "Enter":
    case " ":
      return row === null ? null : { index: at, activate: true };
    default: {
      if (key.length !== 1 || typed === "") {
        return null;
      }
      const from = typed.length === 1 ? slot + 1 : Math.max(slot, 0);
      const order = [...stops.slice(from), ...stops.slice(0, from)];
      const hit = order.find((index) => {
        const label = rows[index]!.label;
        return typeof label === "string" && label.toLowerCase().startsWith(typed.toLowerCase());
      });
      return hit === undefined ? null : { index: hit };
    }
  }
}

/** The rows of a long list that are on screen, with a few either side so a fast scroll never shows a gap. */
export function windowOf(scrollTop: number, viewport: number, rowHeight: number, count: number, overscan = 8): { from: number; to: number } {
  return { from: Math.max(0, Math.floor(scrollTop / rowHeight) - overscan), to: Math.min(count, Math.ceil((scrollTop + viewport) / rowHeight) + overscan) };
}
