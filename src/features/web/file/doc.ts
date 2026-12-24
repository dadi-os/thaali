/** The version of a file the box held when the tab last read or wrote it. */
export type Version = { text: string; etag: string };

/** Who changed a file under the tab, and when. */
export type Change = { by: string; at: string };

/** A change made on the box while the buffer holds edits: the buffer is not touched until the person chooses. */
export type Pending = { etag: string } & Change;

/** A save the box refused because the file is no longer the one the tab read: the box's version, held for the person's choice. */
export type Conflict = { theirs: Version } & Change;

/**
 * One open file as the tab holds it. The buffer itself lives in the editor; `dirty` says it differs from `base`.
 * `before` is the version a followed change replaced, which is what the diff shows after a helper writes.
 */
export type Doc = {
  base: Version;
  dirty: boolean;
  saving: boolean;
  /** The box changed the file while edits were unsaved. */
  pending: Pending | null;
  conflict: Conflict | null;
  /** The last change taken in from the box and its previous version. */
  followed: { before: Version; change: Change } | null;
};

/** Everything that moves a {@link Doc}. */
export type DocEvent =
  | { type: "edited"; dirty: boolean }
  | { type: "changed"; etag: string; change: Change }
  | { type: "followed"; version: Version; change: Change }
  | { type: "saving" }
  | { type: "saved"; version: Version }
  | { type: "refused"; theirs: Version; change: Change }
  | { type: "failed" }
  | { type: "reloaded"; version: Version }
  | { type: "kept" };

/** A document just read from the box. */
export function openDoc(base: Version): Doc {
  return { base, dirty: false, saving: false, pending: null, conflict: null, followed: null };
}

/** The new state after `event`. A change to the file never replaces unsaved edits: it becomes `pending`, or, after a refused save, `conflict`. */
export function stepDoc(doc: Doc, event: DocEvent): Doc {
  switch (event.type) {
    case "edited":
      return event.dirty === doc.dirty ? doc : { ...doc, dirty: event.dirty };
    case "changed":
      return event.etag === doc.base.etag || doc.saving ? doc : doc.dirty ? { ...doc, pending: { etag: event.etag, ...event.change } } : doc;
    case "followed":
      return { ...openDoc(event.version), followed: { before: doc.base, change: event.change } };
    case "saving":
      return { ...doc, saving: true };
    case "saved":
      return { ...doc, base: event.version, dirty: false, saving: false, pending: null, conflict: null };
    case "refused":
      return { ...doc, saving: false, conflict: { theirs: event.theirs, ...event.change } };
    case "failed":
      return { ...doc, saving: false };
    case "reloaded":
      return { ...openDoc(event.version), followed: doc.followed };
    case "kept":
      return doc.conflict === null ? doc : { ...doc, base: doc.conflict.theirs, conflict: null, pending: null };
  }
}

/** What the diff mode compares: the text to show as the old side and what to call the comparison; null when nothing differs to be shown. */
export type Comparison = { label: string; original: string };

/** The comparison diff mode shows: a refused save compares the box's version with the edits, unsaved edits compare with what was read, and a followed change compares with the version it replaced. */
export function comparisonOf(doc: Doc, who: (by: string) => string): Comparison | null {
  if (doc.conflict !== null) {
    return { label: `Their version → yours`, original: doc.conflict.theirs.text };
  }
  if (doc.dirty) {
    return { label: "Unsaved changes", original: doc.base.text };
  }
  if (doc.followed !== null) {
    return { label: `Changed by ${who(doc.followed.change.by)}`, original: doc.followed.before.text };
  }
  return null;
}

/** Who a `by` value names, in words: `helper:<id>` is a helper, `user` is you. */
export function byWords(by: string): string {
  return by === "user" ? "you" : by.startsWith("helper:") ? "a helper" : "something on the box";
}
