/** The most rows and columns of a sheet the grid reads; a sheet past either is shown cut, and says how much was left out. */
export const MAX_ROWS = 100_000;
export const MAX_COLS = 200;

/** The largest spreadsheet file the viewer parses (parsing a workbook costs several times its size in memory). */
export const MAX_SHEET_BYTES = 25 * 1024 * 1024;

/** One sheet of a workbook as the grid shows it. */
export type SheetData = {
  name: string;
  /** Formatted cell text, row by row; the first row is the header. */
  rows: string[][];
  /** Rows and columns the sheet holds, which can be more than `rows` carries. */
  totalRows: number;
  totalCols: number;
  /** The width in px of each shown column. */
  widths: number[];
};

const CHAR_PX = 7.4;
const MIN_COL = 56;
const MAX_COL = 320;

/** Column widths from the text in the first rows, within sane bounds. */
export function columnWidths(rows: string[][], cols: number): number[] {
  return Array.from({ length: cols }, (_, c) => {
    let longest = 0;
    for (let r = 0; r < Math.min(rows.length, 200); r++) {
      longest = Math.max(longest, (rows[r]?.[c] ?? "").length);
    }
    return Math.max(
      MIN_COL,
      Math.min(MAX_COL, Math.round(longest * CHAR_PX + 24)),
    );
  });
}

/** Reads every sheet of a workbook (xlsx, xlsm, xls, ods) or a delimited text file (csv, tsv). SheetJS loads on first use. */
export async function readSheets(
  bytes: Uint8Array,
  extension: string,
): Promise<SheetData[]> {
  const { read, utils } = await import("@e965/xlsx");
  const delimited = extension === "csv" || extension === "tsv";
  const book = delimited
    ? read(new TextDecoder().decode(bytes), {
        type: "string",
        ...(extension === "tsv" ? { FS: "\t" } : {}),
        cellDates: true,
      })
    : read(bytes, { type: "array", cellDates: true });
  return book.SheetNames.map((name) => {
    const all = utils.sheet_to_json<unknown[]>(book.Sheets[name]!, {
      header: 1,
      raw: false,
      defval: "",
      blankrows: true,
    });
    const totalCols = all.reduce((most, row) => Math.max(most, row.length), 0);
    const cols = Math.min(totalCols, MAX_COLS);
    const rows = all
      .slice(0, MAX_ROWS)
      .map((row) =>
        Array.from({ length: cols }, (_, c) => String(row[c] ?? "")),
      );
    return {
      name,
      rows,
      totalRows: all.length,
      totalCols,
      widths: columnWidths(rows, cols),
    };
  });
}

/** Which rows of a list `rowHeight` px tall are in view in a scroll area `viewport` px tall at `scrollTop`, with `overscan` rows either side. */
export function visibleRows(
  scrollTop: number,
  viewport: number,
  rowHeight: number,
  total: number,
  overscan = 8,
): { start: number; end: number } {
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const end = Math.min(
    total,
    Math.ceil((scrollTop + viewport) / rowHeight) + overscan,
  );
  return { start, end };
}
