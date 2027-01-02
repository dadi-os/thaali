import { describe, expect, it } from "vitest";
import { surfaceOf } from "./dispatch";

describe("surfaceOf", () => {
  it("opens code and prose as editable text", () => {
    expect(surfaceOf("text/plain", "solver.ts")).toMatchObject({ body: "text", editable: true, renders: "none" });
    expect(surfaceOf("application/json", "a.json")).toMatchObject({ body: "text", editable: true });
  });
  it("gives Markdown, SVG, tables and HTML pages a rendered form as well as their text", () => {
    expect(surfaceOf("text/html", "index.html")).toMatchObject({ body: "text", editable: true, renders: "page" });
    expect(surfaceOf("text/plain", "old.htm")).toMatchObject({ renders: "page" });
    expect(surfaceOf("text/markdown", "n.md")).toMatchObject({ renders: "markdown" });
    expect(surfaceOf("image/svg+xml", "a.svg")).toMatchObject({ body: "text", renders: "image" });
    expect(surfaceOf("text/csv", "a.csv")).toMatchObject({ renders: "sheet" });
  });
  it("renders what is not text and says honestly when nothing can show a file", () => {
    expect(surfaceOf("image/png", "a.png")).toMatchObject({ body: "rendered", kind: "image", editable: false });
    expect(surfaceOf("application/pdf", "a.pdf")).toMatchObject({ body: "rendered", kind: "pdf" });
    expect(surfaceOf("application/octet-stream", "a.bin")).toMatchObject({ body: "info" });
  });
});
