/** Layout is a composed tab's arrangement as stored and sent to the box: a pane, or a split whose sizes are the fractions each child takes. A row runs left to right, a column top to bottom. */
export type Layout = { pane: string } | { split: "row" | "column"; sizes: number[]; children: Layout[] };
/** Side is a direction from a pane or from the whole view. */
export type Side = "left" | "right" | "up" | "down";
/** Box is a rectangle in px or in any other unit. */
export type Box = { x: number; y: number; width: number; height: number };

type Split = Extract<Layout, { split: string }>;

/** MAX_PANES is the most panes a composed tab holds. */
export const MAX_PANES = 4;
/** MIN_SHARE is the least fraction of its split a child may have. */
export const MIN_SHARE = 0.08;
/** Least size of a pane in px, cap included. */
export const MIN_PANE = { width: 280, height: 160 };
/** The one spacing of a composed view in px: the gap between panes, which is the divider, and the inset of the panes from the view's edges. */
export const SEAM = 6;
/** Within this many px of the view's outer edge a drop lands beside the whole view. */
export const EDGE_PX = 30;

const MIN_PANES = 2;
const SUM_SLACK = 0.001;
const EPSILON = 1e-9;

const total = (sizes: readonly number[]) => sizes.reduce((sum, size) => sum + size, 0);

const directionOf = (side: Side) => (side === "left" || side === "right" ? "row" : "column");

const comesBefore = (side: Side) => side === "left" || side === "up";

/** leavesOf is the pane ids of the layout in reading order (depth-first). */
export function leavesOf(layout: Layout): string[] {
  return "pane" in layout ? [layout.pane] : layout.children.flatMap(leavesOf);
}

/** hasLeaf reports whether the pane is in the layout. */
export function hasLeaf(layout: Layout, id: string): boolean {
  return "pane" in layout ? layout.pane === id : layout.children.some((child) => hasLeaf(child, id));
}

/** Merges same-direction nests into the parent (children take their part of the share), replaces a one-child split by its child, and scales sizes to sum to exactly 1. Returns a new tree; never mutates. */
export function normalize(layout: Layout): Layout {
  if ("pane" in layout) return { pane: layout.pane };
  const children: Layout[] = [];
  const sizes: number[] = [];
  layout.children.forEach((raw, i) => {
    const child = normalize(raw);
    const share = layout.sizes[i] ?? 0;
    if ("split" in child && child.split === layout.split) {
      children.push(...child.children);
      sizes.push(...child.sizes.map((size) => size * share));
    } else {
      children.push(child);
      sizes.push(share);
    }
  });
  const [only] = children;
  if (only && children.length === 1) return only;
  const sum = total(sizes);
  const scaled = sizes.map((size) => size / sum);
  scaled[scaled.length - 1] = 1 - total(scaled.slice(0, -1));
  return { split: layout.split, sizes: scaled, children };
}

function fitShares(sizes: readonly number[]): number[] {
  const sum = total(sizes);
  let out = sizes.map((size) => size / sum);
  for (let pass = 0; pass < out.length; pass += 1) {
    const small = out.filter((size) => size < MIN_SHARE).length;
    if (small === 0) break;
    const scale = (1 - small * MIN_SHARE) / total(out.filter((size) => size >= MIN_SHARE));
    out = out.map((size) => (size < MIN_SHARE ? MIN_SHARE : size * scale));
  }
  return out;
}

function settle(layout: Layout): Layout {
  const fit = (node: Layout): Layout => ("pane" in node ? node : { split: node.split, sizes: fitShares(node.sizes), children: node.children.map(fit) });
  return normalize(fit(normalize(layout)));
}

/** Why a layout cannot be stored, or null: checks 2..4 leaves, distinct leaves, sizes length, MIN_SHARE, sum within 0.001 of 1, and when `members` is given that the leaves are exactly those ids. Run on the normalized tree. */
export function layoutProblem(layout: Layout, members?: readonly string[]): string | null {
  const malformed = (node: Layout): string | null => {
    if ("pane" in node) return node.pane ? null : "a pane has no tab id";
    if (node.children.length < 2) return "a split has at least two children";
    if (node.sizes.length !== node.children.length) return "a split has one size for each child";
    if (node.sizes.some((size) => !Number.isFinite(size) || size <= 0)) return "sizes are fractions above 0";
    if (Math.abs(total(node.sizes) - 1) > SUM_SLACK) return "the sizes of a split sum to 1";
    return node.children.map(malformed).find((problem) => problem !== null) ?? null;
  };
  const tooSmall = (node: Layout): boolean => "split" in node && (node.sizes.some((size) => size < MIN_SHARE - EPSILON) || node.children.some(tooSmall));
  const problem = malformed(layout);
  if (problem) return problem;
  const tree = normalize(layout);
  if (tooSmall(tree)) return "no pane takes less than 0.08 of its split";
  const leaves = leavesOf(tree);
  if (leaves.length < MIN_PANES || leaves.length > MAX_PANES) return "a layout has two to four panes";
  const seen = new Set(leaves);
  if (seen.size !== leaves.length) return "a pane is in the layout twice";
  if (members && (new Set(members).size !== seen.size || !members.every((id) => seen.has(id)))) return "the layout's panes are not the composed tab's panes";
  return null;
}

function joined(parent: Split, at: number, incoming: string): Split {
  const n = parent.children.length;
  const sizes = parent.sizes.map((size) => (size * n) / (n + 1));
  const children = [...parent.children];
  sizes.splice(at, 0, 1 / (n + 1));
  children.splice(at, 0, { pane: incoming });
  return { split: parent.split, sizes, children };
}

function halves(node: Layout, incoming: string, side: Side): Split {
  const leaf = { pane: incoming };
  return { split: directionOf(side), sizes: [0.5, 0.5], children: comesBefore(side) ? [leaf, node] : [node, leaf] };
}

/** `incoming` placed on `side` of the leaf `at`. When `at` sits in a split of that direction, incoming becomes a new child next to it with share 1/(n+1), the others keeping their proportions (scaled by n/(n+1)); otherwise the leaf is replaced by a two-child split, halves. `at` being the root leaf gives a two-child split. Unknown `at`: falls back to splitRoot. Result normalized. */
export function splitLeaf(layout: Layout, at: string, incoming: string, side: Side): Layout {
  if (!hasLeaf(layout, at)) return splitRoot(layout, incoming, side);
  const insert = (node: Layout): Layout => {
    if ("pane" in node) return node.pane === at ? halves(node, incoming, side) : node;
    const index = node.children.findIndex((child) => "pane" in child && child.pane === at);
    if (index >= 0 && node.split === directionOf(side)) return joined(node, comesBefore(side) ? index : index + 1, incoming);
    return { ...node, children: node.children.map(insert) };
  };
  return settle(insert(layout));
}

/** `incoming` as a full-height column (left/right) or full-width row (up/down) of the whole view: a new child of the root with share 1/(n+1) when the root is a split of that direction, else a new root split with halves. */
export function splitRoot(layout: Layout, incoming: string, side: Side): Layout {
  if ("split" in layout && layout.split === directionOf(side)) {
    return settle(joined(layout, comesBefore(side) ? 0 : layout.children.length, incoming));
  }
  return settle(halves(layout, incoming, side));
}

/** The layout without the leaf: its share goes to its siblings in proportion; a split left with one child becomes that child (then normalized). Null when the leaf was the only one; the same layout when it is not there. */
export function removeLeaf(layout: Layout, id: string): Layout | null {
  if (!hasLeaf(layout, id)) return layout;
  const without = (node: Layout): Layout | null => {
    if ("pane" in node) return node.pane === id ? null : node;
    const children: Layout[] = [];
    const sizes: number[] = [];
    node.children.forEach((child, i) => {
      const kept = without(child);
      if (kept) {
        children.push(kept);
        sizes.push(node.sizes[i] ?? 0);
      }
    });
    return children.length === 0 ? null : { split: node.split, sizes, children };
  };
  const rest = without(layout);
  return rest && settle(rest);
}

function renamed(layout: Layout, name: (id: string) => string): Layout {
  return "pane" in layout ? { pane: name(layout.pane) } : { split: layout.split, sizes: [...layout.sizes], children: layout.children.map((child) => renamed(child, name)) };
}

/** swapLeaves is the layout with the two panes in each other's places; the same layout unless both are in it. */
export function swapLeaves(layout: Layout, a: string, b: string): Layout {
  if (a === b || !hasLeaf(layout, a) || !hasLeaf(layout, b)) return layout;
  return renamed(layout, (id) => (id === a ? b : id === b ? a : id));
}

/** removeLeaf then splitLeaf (or splitRoot when `at` is null). Returns the same layout if the leaf is absent or would be the only one. */
export function moveLeaf(layout: Layout, id: string, at: string | null, side: Side): Layout {
  if (at === id || !hasLeaf(layout, id)) return layout;
  const rest = removeLeaf(layout, id);
  if (!rest) return layout;
  return at === null ? splitRoot(rest, id, side) : splitLeaf(rest, at, id, side);
}

/** replaceLeaf is the layout with the pane `id` standing as `next`, everything else kept. */
export function replaceLeaf(layout: Layout, id: string, next: string): Layout {
  return hasLeaf(layout, id) ? renamed(layout, (leaf) => (leaf === id ? next : leaf)) : layout;
}

/** Whether two layouts are the same tree with every size within `tolerance` (default 0.005). */
export function sameLayout(a: Layout, b: Layout, tolerance = 0.005): boolean {
  if ("pane" in a || "pane" in b) return "pane" in a && "pane" in b && a.pane === b.pane;
  if (a.split !== b.split || a.children.length !== b.children.length || a.sizes.length !== b.sizes.length) return false;
  if (!a.sizes.every((size, i) => Math.abs(size - (b.sizes[i] ?? NaN)) <= tolerance + EPSILON)) return false;
  return a.children.every((child, i) => {
    const other = b.children[i];
    return other !== undefined && sameLayout(child, other, tolerance);
  });
}

function measure(layout: Layout, box: Box, seam: number) {
  const rects = new Map<string, Box>();
  const dividers: Divider[] = [];
  const walk = (node: Layout, area: Box, path: number[]) => {
    if ("pane" in node) {
      rects.set(node.pane, area);
      return;
    }
    const row = node.split === "row";
    const length = row ? area.width : area.height;
    const span = length - seam * (node.children.length - 1);
    const end = (row ? area.x : area.y) + length;
    let from = row ? area.x : area.y;
    node.children.forEach((child, index) => {
      const last = index === node.children.length - 1;
      const size = last ? end - from : span * (node.sizes[index] ?? 0);
      walk(child, row ? { ...area, x: from, width: size } : { ...area, y: from, height: size }, [...path, index]);
      if (!last) {
        const rect = row ? { ...area, x: from + size, width: seam } : { ...area, y: from + size, height: seam };
        dividers.push({ path, index, direction: node.split, rect, span, from });
      }
      from += size + seam;
    });
  };
  walk(layout, box, []);
  return { rects, dividers };
}

/** Where each leaf is drawn inside `box`, with `seam` px between the children of every split (the seam comes out of the split's length before the shares are applied). Values are NOT rounded. */
export function rectsOf(layout: Layout, box: Box, seam = SEAM): Map<string, Box> {
  return measure(layout, box, seam).rects;
}

/** One divider: between children `index` and `index + 1` of the split at `path` (child indexes from the root). `rect` is its seam in the box; `span` is the length in px the split's shares divide (its length minus its seams), and `from` the px position along the axis where child `index` begins. */
export type Divider = { path: number[]; index: number; direction: "row" | "column"; rect: Box; span: number; from: number };

/** dividersOf is every divider of the layout as drawn inside `box`. */
export function dividersOf(layout: Layout, box: Box, seam = SEAM): Divider[] {
  return measure(layout, box, seam).dividers;
}

function splitAtPath(layout: Layout, path: readonly number[]): Split | null {
  let node: Layout | undefined = layout;
  for (const index of path) node = node && "split" in node ? node.children[index] : undefined;
  return node && "split" in node ? node : null;
}

/** The layout with the divider at (`path`, `index`) moved so that child `index` takes `share` of the split; only child index and index+1 change (their sum is kept), each held to at least `least` (default MIN_SHARE). */
export function resized(layout: Layout, path: readonly number[], index: number, share: number, least = MIN_SHARE): Layout {
  const target = splitAtPath(layout, path);
  const first = target?.sizes[index];
  const second = target?.sizes[index + 1];
  if (!target || first === undefined || second === undefined) return layout;
  const pair = first + second;
  const held = pair < least * 2 ? pair / 2 : Math.min(Math.max(share, least), pair - least);
  const rebuild = (node: Layout, depth: number): Layout => {
    if (!("split" in node)) return node;
    if (depth === path.length) {
      const sizes = [...node.sizes];
      sizes[index] = held;
      sizes[index + 1] = pair - held;
      return { ...node, sizes };
    }
    return { ...node, children: node.children.map((child, i) => (i === path[depth] ? rebuild(child, depth + 1) : child)) };
  };
  return rebuild(layout, 0);
}

/** As {@link resized}, stopping where a pane drawn in `box` would go under {@link MIN_PANE}: a divider is not dragged past what its panes can be. A layout that does not fit `box` as it is moves freely. */
export function resizedWithin(layout: Layout, path: readonly number[], index: number, share: number, box: Box): Layout {
  const asked = resized(layout, path, index, share);
  if (fits(asked, box) || !fits(layout, box)) return asked;
  let good = sharesAt(layout, path, index).share;
  let bad = share;
  for (let step = 0; step < 12; step += 1) {
    const mid = (good + bad) / 2;
    if (fits(resized(layout, path, index, mid), box)) good = mid;
    else bad = mid;
  }
  return resized(layout, path, index, good);
}

/** The share child `index` of the split at `path` has, and the sum of it and its next sibling. */
export function sharesAt(layout: Layout, path: readonly number[], index: number): { share: number; pair: number } {
  const sizes = splitAtPath(layout, path)?.sizes;
  const share = sizes?.[index] ?? 0;
  return { share, pair: share + (sizes?.[index + 1] ?? 0) };
}

/** Whether every pane gets at least `min` in `box`. */
export function fits(layout: Layout, box: Box, seam = SEAM, min: { width: number; height: number } = MIN_PANE): boolean {
  return [...rectsOf(layout, box, seam).values()].every((rect) => rect.width >= min.width - EPSILON && rect.height >= min.height - EPSILON);
}

/** The pane reached from `id` going `side`: among panes lying wholly on that side, the one sharing the most edge length with it (ties: the nearest, then reading order); null when none. Computed on rectsOf(layout, a unit box). */
export function neighbour(layout: Layout, id: string, side: Side): string | null {
  const rects = rectsOf(layout, { x: 0, y: 0, width: 1, height: 1 }, 0);
  const own = rects.get(id);
  if (!own) return null;
  const across = directionOf(side) === "row";
  let best: { id: string; shared: number; gap: number } | null = null;
  for (const [other, rect] of rects) {
    const gap = {
      left: own.x - (rect.x + rect.width),
      right: rect.x - (own.x + own.width),
      up: own.y - (rect.y + rect.height),
      down: rect.y - (own.y + own.height),
    }[side];
    const shared = across
      ? Math.min(own.y + own.height, rect.y + rect.height) - Math.max(own.y, rect.y)
      : Math.min(own.x + own.width, rect.x + rect.width) - Math.max(own.x, rect.x);
    if (other === id || gap < -EPSILON || shared <= EPSILON) continue;
    if (!best || shared > best.shared + EPSILON || (shared > best.shared - EPSILON && gap < best.gap - EPSILON)) best = { id: other, shared, gap };
  }
  return best?.id ?? null;
}

/** Where a pending pane opens beside `at` by default: "right" when the pane's rect in `box` is at least as wide as tall, else "down". */
export function defaultSide(layout: Layout, at: string, box: Box, seam = SEAM): Side {
  const rect = rectsOf(layout, box, seam).get(at);
  return !rect || rect.width >= rect.height ? "right" : "down";
}

/** What a drop at a point means. */
export type DropSpot = { kind: "beside"; at: string; side: Side } | { kind: "edge"; side: Side };

/**
 * Sides first (SPEC 7.2): find the pane under the point (a point in a seam belongs to the nearest pane). With two or more panes and the point within EDGE_PX of the box's outer edge: { kind: "edge", side } for the nearest edge.
 * Otherwise the top quarter of the pane is "up", the bottom quarter "down", else left half "left" / right half "right". Null when the point is outside the box.
 */
export function spotAt(layout: Layout, box: Box, x: number, y: number, seam = SEAM): DropSpot | null {
  if (x < box.x || y < box.y || x > box.x + box.width || y > box.y + box.height) return null;
  const rects = [...rectsOf(layout, box, seam)];
  if (rects.length > 1) {
    const edges: [Side, number][] = [
      ["left", x - box.x],
      ["right", box.x + box.width - x],
      ["up", y - box.y],
      ["down", box.y + box.height - y],
    ];
    const [side, distance] = edges.reduce((near, edge) => (edge[1] < near[1] ? edge : near));
    if (distance <= EDGE_PX) return { kind: "edge", side };
  }
  const away = (rect: Box) => Math.hypot(Math.max(rect.x - x, 0, x - rect.x - rect.width), Math.max(rect.y - y, 0, y - rect.y - rect.height));
  const [at, rect] = rects.reduce((near, entry) => (away(entry[1]) < away(near[1]) ? entry : near));
  const down = (y - rect.y) / rect.height;
  const side = down < 0.25 ? "up" : down > 0.75 ? "down" : x - rect.x < rect.width / 2 ? "left" : "right";
  return { kind: "beside", at, side };
}

/** The layout a drop gives: `incoming` (removed first when it is already a leaf) placed at `spot`. Null when the result would exceed MAX_PANES. */
export function layoutFor(layout: Layout, incoming: string, spot: DropSpot): Layout | null {
  if (spot.kind === "beside" && spot.at === incoming) return layout;
  const rest = removeLeaf(layout, incoming);
  if (!rest) return layout;
  if (leavesOf(rest).length >= MAX_PANES) return null;
  return spot.kind === "edge" ? splitRoot(rest, incoming, spot.side) : splitLeaf(rest, spot.at, incoming, spot.side);
}

/** layoutFor with the fit rule of SPEC 7.2: when the result does not fit `box` and the spot was a stack (up/down beside a pane), the side (left or right, by which half the point is in, passed as `fallback`) is tried instead; null when nothing fits. */
export function plannedDrop(
  layout: Layout,
  incoming: string,
  spot: DropSpot,
  box: Box,
  fallback: "left" | "right",
  seam = SEAM,
  min: { width: number; height: number } = MIN_PANE,
): { layout: Layout; spot: DropSpot } | null {
  const tried: DropSpot[] = [spot];
  if (spot.kind === "beside" && directionOf(spot.side) === "column") tried.push({ ...spot, side: fallback });
  for (const candidate of tried) {
    const result = layoutFor(layout, incoming, candidate);
    if (result && fits(result, box, seam, min)) return { layout: result, spot: candidate };
  }
  return null;
}

/** Snap candidates for a divider: shares of the split's own length at 1/2, 1/3, 2/3 of the pair expressed as child `index`'s share, plus `pinned` when given. Returns the snapped share if `share` is within `within` px (given `span` px) of one, else `share`, and whether it snapped. */
export function snapped(share: number, pair: number, span: number, pinned?: number, within = 8): { share: number; snapped: boolean } {
  const candidates = [pair / 2, pair / 3, (pair * 2) / 3, ...(pinned === undefined ? [] : [pinned])];
  const nearest = candidates.reduce((near, candidate) => (Math.abs(candidate - share) < Math.abs(near - share) ? candidate : near));
  return Math.abs(nearest - share) * span <= within + EPSILON ? { share: nearest, snapped: true } : { share, snapped: false };
}
