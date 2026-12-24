import { describe, expect, it } from "vitest";
import { byWords, comparisonOf, openDoc, stepDoc } from "./doc";

const v = (text: string, etag: string) => ({ text, etag });
const helper = { by: "helper:b-1", at: "2026-12-24T10:00:00Z" };

describe("doc", () => {
  it("keeps unsaved edits when the box changes the file, and says so", () => {
    let doc = stepDoc(openDoc(v("a", "1")), { type: "edited", dirty: true });
    doc = stepDoc(doc, { type: "changed", etag: "2", change: helper });
    expect(doc.pending).toEqual({ etag: "2", ...helper });
    expect(doc.dirty).toBe(true);
  });

  it("ignores a change that names the version it already holds, and any change while saving", () => {
    const clean = openDoc(v("a", "1"));
    expect(stepDoc(clean, { type: "changed", etag: "1", change: helper })).toBe(clean);
    const saving = stepDoc(stepDoc(clean, { type: "edited", dirty: true }), { type: "saving" });
    expect(stepDoc(saving, { type: "changed", etag: "2", change: helper }).pending).toBeNull();
  });

  it("takes a followed change into a clean buffer and remembers the version it replaced", () => {
    const doc = stepDoc(openDoc(v("a", "1")), { type: "followed", version: v("b", "2"), change: helper });
    expect(doc.base).toEqual(v("b", "2"));
    expect(doc.followed?.before.text).toBe("a");
    expect(comparisonOf(doc, byWords)).toEqual({ label: "Changed by a helper", original: "a" });
  });

  it("holds the box's version after a refused save, and compares it with the edits", () => {
    let doc = stepDoc(openDoc(v("a", "1")), { type: "edited", dirty: true });
    doc = stepDoc(stepDoc(doc, { type: "saving" }), { type: "refused", theirs: v("t", "3"), change: helper });
    expect(doc.saving).toBe(false);
    expect(comparisonOf(doc, byWords)?.original).toBe("t");
  });

  it("keep mine adopts the box's etag so the next save is explicit, and a save clears everything", () => {
    let doc = stepDoc(openDoc(v("a", "1")), { type: "edited", dirty: true });
    doc = stepDoc(stepDoc(doc, { type: "saving" }), { type: "refused", theirs: v("t", "3"), change: helper });
    doc = stepDoc(doc, { type: "kept" });
    expect(doc.base.etag).toBe("3");
    expect(doc.conflict).toBeNull();
    expect(doc.dirty).toBe(true);
    const saved = stepDoc(doc, { type: "saved", version: v("m", "4") });
    expect(saved).toEqual(openDoc(v("m", "4")));
  });

  it("compares unsaved edits with what was read, and nothing when nothing differs", () => {
    expect(comparisonOf(openDoc(v("a", "1")), byWords)).toBeNull();
    expect(comparisonOf(stepDoc(openDoc(v("a", "1")), { type: "edited", dirty: true }), byWords)).toEqual({ label: "Unsaved changes", original: "a" });
  });
});
