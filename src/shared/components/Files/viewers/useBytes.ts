import { useEffect, useState } from "react";
import type { FileSource } from "./source";

/** The most bytes a viewer that reads a whole file into memory takes; past it the viewer says so instead of stalling the window. */
export const MAX_VIEW_BYTES = 80 * 1024 * 1024;

/** What {@link useBytes} reports. */
export type BytesState =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "too-big"; size: number }
  | { state: "ready"; bytes: Uint8Array };

/** Reads the file's bytes once for a viewer that decodes them itself; a file past `limit` is reported, never read. */
export function useBytes(
  source: FileSource,
  limit: number = MAX_VIEW_BYTES,
): BytesState {
  const [result, setResult] = useState<BytesState>({ state: "loading" });
  useEffect(() => {
    let live = true;
    setResult({ state: "loading" });
    if (source.size > limit) {
      setResult({ state: "too-big", size: source.size });
      return;
    }
    source
      .loadBlob()
      .then((blob) => blob.arrayBuffer())
      .then(
        (buffer) =>
          live && setResult({ state: "ready", bytes: new Uint8Array(buffer) }),
      )
      .catch(
        (error: unknown) =>
          live &&
          setResult({
            state: "error",
            message: error instanceof Error ? error.message : String(error),
          }),
      );
    return () => {
      live = false;
    };
  }, [source, limit]);
  return result;
}

/** A byte count in words: `1.4 MB`. */
export function bytesLabel(size: number): string {
  if (size < 1024) {
    return `${size} B`;
  }
  const units = ["KB", "MB", "GB"];
  let value = size / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}
