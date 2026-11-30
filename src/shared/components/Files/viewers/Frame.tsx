import type { ReactNode } from "react";
import { bytesLabel, MAX_VIEW_BYTES, type BytesState } from "./useBytes";
import { ViewerNotice } from "./Notice";
import type { FileSource } from "./source";

/** The panel body while a viewer's bytes load, or the specific notice when they cannot be read or are too big; `ready` hands the bytes to `children`. */
export function BytesFrame({
  source,
  what,
  bytes,
  limit = MAX_VIEW_BYTES,
  children,
}: {
  source: FileSource;
  what: string;
  bytes: BytesState;
  limit?: number;
  children: (bytes: Uint8Array) => ReactNode;
}) {
  if (bytes.state === "loading") {
    return (
      <div
        aria-label={`Loading ${source.name}`}
        className="flex flex-col gap-2.5 px-6 py-6"
      >
        {[72, 54, 88, 40, 66].map((width) => (
          <span
            key={width}
            className="h-2.5 animate-pulse rounded-full bg-rule/60"
            style={{ width: `${width}%` }}
          />
        ))}
      </div>
    );
  }
  if (bytes.state === "error") {
    return (
      <ViewerNotice
        source={source}
        title={`Could not read this ${what}`}
        detail={bytes.message}
      />
    );
  }
  if (bytes.state === "too-big") {
    return (
      <ViewerNotice
        source={source}
        title={`This ${what} is too large to show here`}
        detail={`It is ${bytesLabel(bytes.size)}; the viewer reads files up to ${bytesLabel(limit)}.`}
      />
    );
  }
  return <>{children(bytes.bytes)}</>;
}
