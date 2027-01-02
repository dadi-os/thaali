import { describe, expect, it } from "vitest";
import { places } from "./places";

describe("places", () => {
  it("hides and shows a tab on this device without forgetting where it is", () => {
    places.set("t", "file:///a/");
    places.hide("t");
    expect(places.isHidden("t")).toBe(true);
    expect(places.get("t")).toBe("file:///a/");
    places.show("t");
    expect(places.isHidden("t")).toBe(false);
  });
  it("hands a request to the tab once", () => {
    places.ask("t", "file:///home/");
    expect(places.take("t")).toEqual({ link: "file:///home/" });
    expect(places.take("t")).toBeUndefined();
  });
  it("remembers the order tabs were closed in, for reopening", () => {
    places.hide("a");
    places.hide("b");
    expect(places.lastClosed(new Set(["a", "b"]))).toBe("b");
    expect(places.lastClosed(new Set(["a"]))).toBe("a");
    places.show("b");
    expect(places.lastClosed(new Set(["a", "b"]))).toBe("a");
    places.forget("a");
    expect(places.lastClosed(new Set(["a", "b"]))).toBeUndefined();
  });
  it("forgets everything of a deleted tab", () => {
    places.set("u", "file:///x");
    places.hide("u");
    places.forget("u");
    expect([places.get("u"), places.isHidden("u")]).toEqual([undefined, false]);
  });
});
