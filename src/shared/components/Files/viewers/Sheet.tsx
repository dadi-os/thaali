import { useEffect, useMemo, useRef, useState } from "react";
import { BytesFrame } from "./Frame";
import { ViewerNotice } from "./Notice";
import {
  MAX_COLS,
  MAX_ROWS,
  MAX_SHEET_BYTES,
  readSheets,
  visibleRows,
  type SheetData,
} from "./sheets";
import { extensionOf } from "./kinds";
import { useBytes } from "./useBytes";
import type { FileSource } from "./source";

const ROW_PX = 30;
const GUTTER_PX = 52;

/** A read-only grid of one sheet: the header row stays at the top while the rest scrolls, and only the rows in view exist in the page. */
function Grid({ sheet }: { sheet: SheetData }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  useEffect(() => {
    const node = scroller.current;
    if (node === null) {
      return;
    }
    node.scrollTop = 0;
    const measure = () =>
      setView({ top: node.scrollTop, height: node.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [sheet]);
  const columns = sheet.widths;
  const width = GUTTER_PX + columns.reduce((sum, w) => sum + w, 0);
  const body = sheet.rows.slice(1);
  const { start, end } = visibleRows(
    view.top,
    view.height,
    ROW_PX,
    body.length,
  );
  const cells = (row: string[], header: boolean) =>
    columns.map((w, c) => (
      <span
        key={c}
        role={header ? "columnheader" : "gridcell"}
        title={row[c]}
        style={{ width: w }}
        className={`block flex-none truncate border-r border-rule/60 px-2.5 ${header ? "font-medium text-ink" : "text-ink"}`}
      >
        {row[c]}
      </span>
    ));
  return (
    <div
      ref={scroller}
      role="grid"
      aria-label={sheet.name}
      data-selectable
      className="scroll min-h-0 flex-1 overflow-auto text-[13px] tabular-nums"
      onScroll={(event) =>
        setView({
          top: event.currentTarget.scrollTop,
          height: event.currentTarget.clientHeight,
        })
      }
    >
      <div style={{ width }} className="relative">
        <div
          role="row"
          style={{ height: ROW_PX }}
          className="sticky top-0 z-10 flex items-center border-b border-rule bg-bone-raised leading-[30px]"
        >
          <span
            style={{ width: GUTTER_PX }}
            className="block flex-none border-r border-rule/60 px-2 text-right text-ink-ghost"
          >
            1
          </span>
          {cells(sheet.rows[0] ?? [], true)}
        </div>
        <div style={{ height: body.length * ROW_PX }} className="relative">
          {body.slice(start, end).map((row, i) => (
            <div
              key={start + i}
              role="row"
              style={{
                position: "absolute",
                top: (start + i) * ROW_PX,
                height: ROW_PX,
              }}
              className="flex items-center border-b border-rule/40 leading-[30px]"
            >
              <span
                style={{ width: GUTTER_PX }}
                className="block flex-none border-r border-rule/60 px-2 text-right text-ink-ghost"
              >
                {start + i + 2}
              </span>
              {cells(row, false)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The workbook: a tab per sheet over its grid, and an honest line when a sheet was cut to the viewer's limits. */
function Workbook({
  source,
  bytes,
}: {
  source: FileSource;
  bytes: Uint8Array;
}) {
  const [sheets, setSheets] = useState<SheetData[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  useEffect(() => {
    let live = true;
    readSheets(bytes, extensionOf(source.name))
      .then((read) => live && setSheets(read))
      .catch(
        (err: unknown) =>
          live && setError(err instanceof Error ? err.message : String(err)),
      );
    return () => {
      live = false;
    };
  }, [bytes, source.name]);
  const sheet = useMemo(
    () => sheets?.[Math.min(active, (sheets?.length ?? 1) - 1)],
    [sheets, active],
  );
  if (error !== null) {
    return (
      <ViewerNotice
        source={source}
        title="Could not read this spreadsheet"
        detail={error}
      />
    );
  }
  if (sheets === null || sheet === undefined) {
    return (
      <span
        aria-label={`Loading ${source.name}`}
        className="m-6 block h-40 animate-pulse rounded bg-rule/60"
      />
    );
  }
  const cutRows = sheet.totalRows > MAX_ROWS;
  const cutCols = sheet.totalCols > MAX_COLS;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {sheet.rows.length === 0 ? (
        <p className="px-6 py-5 text-[13px] text-ink-muted">
          This sheet is empty.
        </p>
      ) : (
        <Grid sheet={sheet} />
      )}
      {cutRows || cutCols ? (
        <p
          role="status"
          className="flex-none border-t border-rule px-4 py-1.5 text-[12px] text-ink-muted"
        >
          {[
            cutRows
              ? `Showing the first ${MAX_ROWS.toLocaleString()} of ${sheet.totalRows.toLocaleString()} rows`
              : null,
            cutCols
              ? `the first ${MAX_COLS} of ${sheet.totalCols.toLocaleString()} columns`
              : null,
          ]
            .filter((part) => part !== null)
            .join(" and ")}
          . Open the file with its default app to see the rest.
        </p>
      ) : null}
      {sheets.length > 1 ? (
        <div
          role="tablist"
          aria-label="Sheets"
          className="scroll flex flex-none gap-1 overflow-x-auto border-t border-rule px-2 py-1.5"
        >
          {sheets.map((candidate, i) => (
            <button
              key={candidate.name + i}
              type="button"
              role="tab"
              aria-selected={i === active}
              onClick={() => setActive(i)}
              className={`ui-trans flex-none rounded-md px-3 py-1 text-[12.5px] ${i === active ? "bg-sage-active font-medium text-ink" : "text-ink-muted hover:bg-hl-hover"}`}
            >
              {candidate.name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** A spreadsheet (xlsx, xls, ods, csv, tsv) in the viewer. */
export default function SheetView({ source }: { source: FileSource }) {
  const bytes = useBytes(source, MAX_SHEET_BYTES);
  return (
    <BytesFrame
      source={source}
      what="spreadsheet"
      bytes={bytes}
      limit={MAX_SHEET_BYTES}
    >
      {(data) => <Workbook source={source} bytes={data} />}
    </BytesFrame>
  );
}
