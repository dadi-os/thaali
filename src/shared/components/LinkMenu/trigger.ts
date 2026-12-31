/** An `@` the person is typing a link after: where it sits and what has been typed since. */
export type Trigger = {
  /** Index of the `@` in the draft. */
  start: number;
  /** The text between the `@` and the caret, with no whitespace in it but the one space after a kind (`:file res`). */
  query: string;
};

/**
 * The link being asked for at `caret`: an `@` that begins the draft or follows whitespace, with only non-space characters between it and the caret (so `a@b.com` never asks).
 * @returns null when the caret is not at the end of such a word
 */
export function findTrigger(text: string, caret: number): Trigger | null {
  let spaced = false;
  for (let at = caret - 1; at >= 0; at -= 1) {
    const char = text[at]!;
    if (/\s/.test(char)) {
      // One space is part of the word when it follows a kind: `@:file res`.
      if (spaced || char !== " " || !/(^|\s)@:[a-z]+$/i.test(text.slice(0, at))) {
        return null;
      }
      spaced = true;
      continue;
    }
    if (char === "@") {
      return at === 0 || /\s/.test(text[at - 1]!) ? { start: at, query: text.slice(at + 1, caret) } : null;
    }
  }
  return null;
}

/**
 * The draft with the `@` word replaced by `link` and a space after it (unless one follows already), and the caret after that space.
 */
export function insertLink(text: string, trigger: Trigger, caret: number, link: string): { text: string; caret: number } {
  const after = text.slice(caret);
  const gap = after === "" || !/^\s/.test(after) ? " " : "";
  const head = `${text.slice(0, trigger.start)}${link}${gap}`;
  return { text: `${head}${after}`, caret: head.length + (gap === "" ? 1 : 0) };
}

/**
 * The draft with `link` put in at `caret` (a dropped link, no `@` word to replace): a space before it unless the caret is at the start or after whitespace, and a space after unless one follows already.
 * `takeOut` undoes just that in whatever the draft has become since: the draft without the link and the spaces that came with it, or null when the link is no longer in it.
 */
export function insertAtCaret(text: string, caret: number, link: string): { text: string; caret: number; takeOut: (now: string) => string | null } {
  const lead = caret === 0 || /\s/.test(text[caret - 1]!) ? "" : " ";
  const trailed = !/^\s/.test(text.slice(caret));
  const done = insertLink(text, { start: caret, query: "" }, caret, `${lead}${link}`);
  const takeOut = (now: string) => {
    const at = now.lastIndexOf(link);
    if (at < 0) {
      return null;
    }
    const before = now.slice(0, at);
    const after = now.slice(at + link.length);
    return `${lead === "" ? before : before.replace(/ $/, "")}${trailed ? after.replace(/^ /, "") : after}`;
  };
  return { ...done, takeOut };
}
