/** A match of a query in one text: how good it is and which characters matched, for drawing them. */
export type Match = { score: number; at: number[] };

/**
 * Matches `query` as a subsequence of `text`, ignoring case. Better matches score higher: characters that run together, begin a word or a path segment, or sit in the last segment (the file's name).
 * @returns null when the query's characters do not all occur in order
 */
export function fuzzyMatch(query: string, text: string): Match | null {
  const needle = query.toLowerCase();
  const hay = text.toLowerCase();
  const nameStart = text.lastIndexOf("/") + 1;
  const at: number[] = [];
  let score = 0;
  let from = 0;
  let previous = -2;
  for (const char of needle) {
    const found = hay.indexOf(char, from);
    if (found < 0) {
      return null;
    }
    const boundary = found === 0 || "/-_. ".includes(text[found - 1]!);
    score += 1 + (found === previous + 1 ? 4 : 0) + (boundary ? 3 : 0) + (found >= nameStart ? 2 : 0);
    at.push(found);
    previous = found;
    from = found + 1;
  }
  const prefix = hay.startsWith(needle, nameStart) ? 12 : 0;
  return { score: prefix + score - at[0]! * 0.05 - text.length * 0.01, at };
}

/**
 * Matches a query against a path, segment by segment once the query has a slash: each typed part (`src`, `co` of `src/co`)
 * matches within one folder or name of the path, in order, so a typed path reaches the place it spells rather than any
 * scatter of its letters. A path whose last segment the last part lands in (the place itself, not something under it)
 * scores higher, the fewer segments left over the better. A query with no slash is {@link fuzzyMatch}.
 * @returns null when the parts cannot all be placed in order
 */
export function pathMatch(query: string, text: string): Match | null {
  const parts = query.split("/").filter((part) => part !== "");
  if (!query.includes("/") || parts.length === 0) {
    return parts.length === 0 && query.includes("/") ? { score: 0, at: [] } : fuzzyMatch(query, text);
  }
  const segments: Array<{ text: string; from: number }> = [];
  let from = 0;
  for (const segment of text.split("/")) {
    segments.push({ text: segment, from });
    from += segment.length + 1;
  }
  const at: number[] = [];
  let score = 0;
  let index = 0;
  let last = -1;
  for (const part of parts) {
    let placed = false;
    for (; index < segments.length; index += 1) {
      const segment = segments[index]!;
      const found = fuzzyMatch(part, segment.text);
      if (found !== null) {
        const whole = segment.text.toLowerCase().startsWith(part.toLowerCase()) ? 10 : 0;
        score += found.score + whole - (index - last - 1) * 4;
        at.push(...found.at.map((one) => one + segment.from));
        last = index;
        index += 1;
        placed = true;
        break;
      }
    }
    if (!placed) {
      return null;
    }
  }
  const left = segments.length - 1 - last;
  return { score: score + (left === 0 ? 8 : 0) - left * 3 - text.length * 0.01, at };
}

/** The items that match `query` (a path-like one segment by segment, see {@link pathMatch}), best first; an empty query keeps them all in their own order. */
export function rank<Item>(items: readonly Item[], query: string, textOf: (item: Item) => string): Array<{ item: Item; at: number[] }> {
  if (query.trim() === "") {
    return items.map((item) => ({ item, at: [] }));
  }
  const matched: Array<{ item: Item; at: number[]; score: number }> = [];
  for (const item of items) {
    const found = pathMatch(query.trim(), textOf(item));
    if (found !== null) {
      matched.push({ item, ...found });
    }
  }
  return matched.sort((a, b) => b.score - a.score);
}

/**
 * A match that reads as what was typed, for a list that mixes kinds (tabs, agents, files) where a loose subsequence would flood it with noise: `query` as one run inside `text` (the name's first), else as a
 * subsequence whose first and last characters lie within a few characters of each other (`crd` finds `Card.tsx`, never `career/resume.pdf`).
 * @returns null when neither holds
 */
export function closeMatch(query: string, text: string): Match | null {
  const needle = query.trim();
  if (needle === "") {
    return null;
  }
  const hay = text.toLowerCase();
  const lower = needle.toLowerCase();
  const nameStart = text.lastIndexOf("/") + 1;
  const run = hay.indexOf(lower, nameStart) >= 0 ? hay.indexOf(lower, nameStart) : hay.indexOf(lower);
  if (run >= 0) {
    const boundary = run === 0 || "/-_. ".includes(text[run - 1]!);
    const score = needle.length * 5 + (boundary ? 3 : 0) + (run >= nameStart ? 2 : 0) + (run === nameStart ? 12 : 0) - run * 0.05 - text.length * 0.01;
    return { score, at: Array.from({ length: needle.length }, (_, index) => run + index) };
  }
  const found = fuzzyMatch(needle, text);
  return found !== null && found.at[found.at.length - 1]! - found.at[0]! + 1 <= needle.length * 2 + 2 ? found : null;
}
