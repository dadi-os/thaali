import type { Completion } from "@codemirror/autocomplete";
import type { Text } from "@codemirror/state";

/** How much of a document is read for words: the stretch around the cursor in the current file, the start of any other. */
const SCAN_CHARS = 200_000;
const MIN_LENGTH = 3;
const MAX_OPTIONS = 80;
const WORD = /[\p{L}\p{N}_$][\p{L}\p{N}_$-]*/gu;

/** How often a word occurs in a document and where its last occurrence ends. */
export type WordStat = { count: number; last: number };

const cache = new WeakMap<Text, Map<string, WordStat>>();

/** The words of `doc` (letters, digits, `_`, `$`, inner `-`; at least three characters) with their counts and last positions; read once per document, which is immutable. */
export function wordsOf(doc: Text): Map<string, WordStat> {
  const known = cache.get(doc);
  if (known !== undefined) {
    return known;
  }
  const text = doc.length > SCAN_CHARS ? doc.sliceString(0, SCAN_CHARS) : doc.toString();
  const stats = new Map<string, WordStat>();
  for (const match of text.matchAll(WORD)) {
    const word = match[0];
    if (word.length >= MIN_LENGTH) {
      const seen = stats.get(word);
      stats.set(word, { count: (seen?.count ?? 0) + 1, last: match.index + word.length });
    }
  }
  cache.set(doc, stats);
  return stats;
}

/**
 * The words worth offering for `prefix`: those of the current file nearest the cursor first, then the commonest, then those of the other files open in the tab. A word scores by how often it occurs and
 * (in the current file) how near its last occurrence is to the cursor; `skipCurrent` leaves the current file out where the language's own completion already offers what is in scope; the editor's own fuzzy matching then orders by how well it fits what was typed, with this as the tie-break through `boost`.
 */
export function wordOptions(prefix: string, current: Text, cursor: number, others: readonly Text[], skipCurrent = false): Completion[] {
  const scored = new Map<string, number>();
  const offer = (stats: Map<string, WordStat>, near: number | null, base: number) => {
    for (const [word, stat] of stats) {
      if (word === prefix) {
        continue;
      }
      const nearness = near === null ? 0 : Math.max(0, 1 - Math.abs(stat.last - near) / 20_000) * 6;
      const score = base + Math.min(8, Math.log2(stat.count) * 3) + nearness;
      if (score > (scored.get(word) ?? -Infinity)) {
        scored.set(word, score);
      }
    }
  };
  if (!skipCurrent) {
    offer(wordsOf(current), cursor, 0);
  }
  for (const other of others) {
    offer(wordsOf(other), null, -8);
  }
  return [...scored]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_OPTIONS * 4)
    .map(([label, score]) => ({ label, boost: Math.round(Math.max(-99, Math.min(99, score))), type: "text" }));
}
