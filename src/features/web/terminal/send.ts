/** The shells on screen, by tab: what types into one as the person's keys would. A shell with no screen has no entry. */
const typers = new Map<string, (text: string) => boolean>();

/** Registers how `tab`'s screen types into its shell; returns the function that takes it back. */
export function registerTyper(tab: string, type: (text: string) => boolean): () => void {
  typers.set(tab, type);
  return () => void typers.delete(tab);
}

/** Types `text` into the shell of `tab`; false when the tab has no live screen to type through. */
export function typeInto(tab: string, text: string): boolean {
  return typers.get(tab)?.(text) ?? false;
}

/** A directory as one shell word, safe for any name: single-quoted, a quote inside it closed, escaped and reopened. */
export function quoteDir(dir: string): string {
  return `'${dir.replace(/'/g, "'\\''")}'`;
}
