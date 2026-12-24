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

/** The items that match `query`, best first; an empty query keeps them all in their own order. */
export function rank<Item>(items: readonly Item[], query: string, textOf: (item: Item) => string): Array<{ item: Item; at: number[] }> {
  if (query.trim() === "") {
    return items.map((item) => ({ item, at: [] }));
  }
  const matched: Array<{ item: Item; at: number[]; score: number }> = [];
  for (const item of items) {
    const found = fuzzyMatch(query.trim(), textOf(item));
    if (found !== null) {
      matched.push({ item, ...found });
    }
  }
  return matched.sort((a, b) => b.score - a.score);
}
