import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { listArchive, listTar, listZip } from "./archives";
import { viewKind } from "./kinds";
import { columnWidths, readSheets, visibleRows } from "./sheets";
import { bytesLabel } from "./useBytes";

const FIXTURES = join(__dirname, "../../../../dev/fixtures/viewer-files");
const sample = (name: string) =>
  new Uint8Array(readFileSync(join(FIXTURES, name)));

describe("viewKind", () => {
  it("names office, archive, media and notebook files by extension whatever their media type", () => {
    const kinds: Array<[string, string, string]> = [
      ["notes.docx", "application/octet-stream", "docx"],
      ["budget.xlsx", "application/vnd.ms-excel", "sheet"],
      ["old.xls", "application/octet-stream", "sheet"],
      ["sheet.ods", "application/octet-stream", "sheet"],
      ["rows.csv", "text/csv", "sheet"],
      ["rows.tsv", "text/plain", "sheet"],
      ["deck.pptx", "application/octet-stream", "pptx"],
      ["a.zip", "application/zip", "archive"],
      ["a.tar.gz", "application/gzip", "archive"],
      ["lab.ipynb", "application/json", "notebook"],
      ["clip.mp4", "application/octet-stream", "video"],
      ["song.flac", "application/octet-stream", "audio"],
      ["logo.svg", "image/svg+xml", "image"],
      ["photo.heic", "application/octet-stream", "image"],
      ["a.pdf", "application/octet-stream", "pdf"],
      ["README.md", "text/plain", "markdown"],
      ["main.py", "text/plain", "text"],
      ["blob.bin", "application/octet-stream", "binary"],
    ];
    for (const [name, mediaType, kind] of kinds) {
      expect(viewKind(mediaType, name), name).toBe(kind);
    }
  });

  it("falls back to the media type for a name with no known extension, and is safe for names like Object properties", () => {
    expect(viewKind("video/webm", "capture")).toBe("video");
    expect(viewKind("application/pdf", "scan")).toBe("pdf");
    expect(viewKind("text/plain", "constructor")).toBe("text");
  });
});

describe("archive listings", () => {
  it("lists a real zip from its central directory", () => {
    const entries = listZip(sample("sample.zip"));
    expect(entries.map((entry) => entry.path)).toEqual([
      "notes/readme.txt",
      "notes/todo.md",
      "data/budget.csv",
    ]);
    expect(entries[0]!.size).toBe(25);
  });

  it("lists a real tar.gz by gunzipping it in memory", async () => {
    const listing = await listArchive(sample("sample.tar.gz"), "sample.tar.gz");
    expect(listing.format).toBe("gzip");
    expect(listing.entries.map((entry) => entry.path)).toEqual([
      "project/main.py",
      "project/README.md",
    ]);
  });

  it("says what is wrong with something that is not an archive", async () => {
    await expect(listArchive(new Uint8Array(600), "x.zip")).rejects.toThrow(
      /not a zip, tar or gzip/,
    );
    expect(() => listZip(new Uint8Array(100))).toThrow(/not a zip/);
    expect(() => listTar(new Uint8Array(0))).not.toThrow();
  });
});

describe("spreadsheets", () => {
  it("reads every sheet of a real xlsx with its header and rows", async () => {
    const sheets = await readSheets(sample("sample.xlsx"), "xlsx");
    expect(sheets.map((sheet) => sheet.name)).toEqual(["Budget", "Grades"]);
    expect(sheets[0]!.rows[0]).toEqual([
      "Month",
      "Rent",
      "Food",
      "Gym",
      "Total",
    ]);
    expect(sheets[0]!.totalRows).toBe(41);
  });

  it("reads a csv with a quoted comma", async () => {
    const [sheet] = await readSheets(sample("sample.csv"), "csv");
    expect(sheet!.rows[3]).toEqual(["Hopper, G.", "Arlington", "95"]);
  });

  it("sizes columns from their text within bounds, and windows rows around the scroll position", () => {
    expect(
      columnWidths(
        [
          [
            "a",
            "a very long cell that would make a huge column indeed, far past the limit of three hundred",
          ],
        ],
        2,
      ),
    ).toEqual([56, 320]);
    expect(visibleRows(0, 300, 30, 1000)).toEqual({ start: 0, end: 18 });
    expect(visibleRows(3000, 300, 30, 1000)).toEqual({ start: 92, end: 118 });
    expect(visibleRows(0, 300, 30, 5)).toEqual({ start: 0, end: 5 });
  });

  it("labels byte counts", () => {
    expect(bytesLabel(512)).toBe("512 B");
    expect(bytesLabel(1536)).toBe("1.5 KB");
    expect(bytesLabel(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});
