/** How a typed text matches a name: `rank` is 0 for the whole name (or all but its extension), 1 its start, 2 the start of a word in it, 3 anywhere in it and 4 only through where it lives or by its letters; `at` are the characters matched, for drawing them. */
export type Match = { rank: number; at: number[] };

const startsWord = (text: string, index: number) => index === 0 || !/[\p{L}\p{N}]/u.test(text[index - 1]!);

/** Where `word` runs in `text`: at the start of a word when it does, else anywhere, else -1. Both are lower case. */
function runOf(word: string, text: string): number {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    if (startsWord(text, at)) {
      return at;
    }
  }
  return text.indexOf(word);
}

/** The characters of `word` in order within a short stretch of `text` (`crd` in `card.tsx`), or null: a scatter across it is noise. */
function lettersOf(word: string, text: string): number[] | null {
  const at: number[] = [];
  for (const char of word) {
    const found = text.indexOf(char, at.length === 0 ? 0 : at[at.length - 1]! + 1);
    if (found < 0) {
      return null;
    }
    at.push(found);
  }
  return at[at.length - 1]! - at[0]! + 1 <= word.length * 2 + 2 ? at : null;
}

/**
 * Matches typed text against a name and where it lives (a folder, a host), ignoring case, by the rules the box finds files with: every word, and every part of a path, must be in the name or in `where`, and what the text's last part does to the name ranks it.
 * @returns null when some word is in neither
 */
export function matchName(typed: string, name: string, where = ""): Match | null {
  const text = typed.trim().toLowerCase().replace(/^~/, "");
  const words = text.split(/[\s/]+/).filter((word) => word !== "");
  const label = name.toLowerCase().replace(/\/$/, "");
  const place = where.toLowerCase();
  if (words.length === 0) {
    return null;
  }
  const at = new Set<number>();
  let elsewhere = false;
  for (const word of words) {
    const run = runOf(word, label);
    if (run >= 0) {
      Array.from({ length: word.length }, (_, index) => at.add(run + index));
    } else if (place.includes(word)) {
      elsewhere = true;
    } else {
      const letters = lettersOf(word, label);
      if (letters === null) {
        return null;
      }
      letters.forEach((index) => at.add(index));
      elsewhere = true;
    }
  }
  const last = text.replace(/\/+$/, "").split("/").pop()!.trim();
  const run = runOf(last, label);
  const rank = label === last || label.replace(/\.[^.]+$/, "") === last ? 0 : run === 0 ? 1 : run > 0 ? (startsWord(label, run) ? 2 : 3) : elsewhere ? 4 : 3;
  return { rank, at: [...at].sort((a, b) => a - b) };
}
