import { useEffect, useRef, useState } from "react";
import { BytesFrame } from "./Frame";
import { ViewerNotice } from "./Notice";
import { listArchive, type ArchiveListing } from "./archives";
import { visibleRows } from "./sheets";
import { bytesLabel, useBytes } from "./useBytes";
import type { FileSource } from "./source";

const ROW_PX = 32;

/** The archive's entries as a virtualised list with sizes; nothing is extracted. */
function Listing({ source, bytes }: { source: FileSource; bytes: Uint8Array }) {
  const [listing, setListing] = useState<ArchiveListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    listArchive(bytes, source.name)
      .then((read) => live && setListing(read))
      .catch(
        (err: unknown) =>
          live && setError(err instanceof Error ? err.message : String(err)),
      );
    return () => {
      live = false;
    };
  }, [bytes, source.name]);
  useEffect(() => {
    const node = scroller.current;
    if (node === null) {
      return;
    }
    const measure = () =>
      setView({ top: node.scrollTop, height: node.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [listing]);
  if (error !== null) {
    return (
      <ViewerNotice
        source={source}
        title="Could not read this archive"
        detail={error}
      />
    );
  }
  if (listing === null) {
    return (
      <span
        aria-label={`Loading ${source.name}`}
        className="m-6 block h-40 animate-pulse rounded bg-rule/60"
      />
    );
  }
  const { entries } = listing;
  const total = entries.reduce((sum, entry) => sum + entry.size, 0);
  const { start, end } = visibleRows(
    view.top,
    view.height,
    ROW_PX,
    entries.length,
  );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <p className="flex-none border-b border-rule px-4 py-2 text-[12px] text-ink-muted">
        {entries.length.toLocaleString()}{" "}
        {entries.length === 1 ? "entry" : "entries"} · {bytesLabel(total)}{" "}
        unpacked · {listing.format}. Listing only: nothing is extracted.
      </p>
      <div
        ref={scroller}
        role="list"
        aria-label="Archive entries"
        data-selectable
        className="scroll min-h-0 flex-1 overflow-auto"
        onScroll={(event) =>
          setView({
            top: event.currentTarget.scrollTop,
            height: event.currentTarget.clientHeight,
          })
        }
      >
        <div style={{ height: entries.length * ROW_PX }} className="relative">
          {entries.slice(start, end).map((entry, i) => (
            <div
              key={start + i}
              role="listitem"
              style={{
                position: "absolute",
                top: (start + i) * ROW_PX,
                height: ROW_PX,
              }}
              className="flex w-full items-center gap-4 border-b border-rule/40 px-4 text-[13px]"
            >
              <span
                className="min-w-0 flex-1 truncate font-mono text-ink"
                title={entry.path}
              >
                {entry.path}
              </span>
              <span className="flex-none tabular-nums text-ink-muted">
                {entry.path.endsWith("/") ? "folder" : bytesLabel(entry.size)}
              </span>
              <span className="w-24 flex-none text-right tabular-nums text-ink-ghost">
                {entry.modified === null
                  ? ""
                  : entry.modified.toLocaleDateString()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A zip, tar or gzip in the viewer. */
export default function ArchiveView({ source }: { source: FileSource }) {
  const bytes = useBytes(source);
  return (
    <BytesFrame source={source} what="archive" bytes={bytes}>
      {(data) => <Listing source={source} bytes={data} />}
    </BytesFrame>
  );
}
