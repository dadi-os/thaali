import { useMemo } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { isMeshOnline, nas } from "../../api";
import { useConnection } from "../../hooks/useConnection";
import type { NasFindEntry, NasFindRequest, NasFound } from "../../../types/nas";

/** How often a search is asked again while the box is still reading its folders, in ms. */
const INDEXING_MS = 500;

const lastOf = (pages: NasFound[] | undefined) => pages?.[pages.length - 1];

/** What a search of the box's files has found so far. */
export type FoundFiles = {
  /** The matches read so far, best first; the ones of the text before while the new ones are on their way. */
  entries: NasFindEntry[];
  /** `offline` while the mesh is out of reach, `loading` until the first answer, `failed` with `error` when Nas refused, else `ready`. */
  status: "offline" | "loading" | "failed" | "ready";
  /** `entries` answer what is asked now; false while they are still those of the text before. */
  settled: boolean;
  /** Nothing can be said to be missing yet: the answer is not here, or the box is still reading its folders. */
  looking: boolean;
  /** The box is still reading its folders, so what is listed may be short. */
  indexing: boolean;
  /** While `indexing`, how much of what the box has found it has read, 0 to 1; null when it is not reading, or while either count is zero (Nas omits zero values). */
  read: number | null;
  error: unknown;
  /** Reads the next page, when there is one and none is being read. */
  loadMore: () => void;
};

/**
 * The box's files and folders matching what is typed, the one search behind every field that finds them (the blank page, the `@` menu, a file tab's address). Each change asks the box at once and
 * withdraws the ask before; the previous matches stay until the new ones arrive, so a list never flashes empty. A null `request` asks nothing and finds nothing.
 */
export function useFoundFiles(request: NasFindRequest | null): FoundFiles {
  const { state: connection } = useConnection();
  const online = isMeshOnline(connection);
  const found = useInfiniteQuery({
    queryKey: ["nas", "find", request?.cwd ?? "", request?.kind ?? "", request?.near ?? "", request?.query ?? ""],
    queryFn: ({ signal, pageParam }) => nas.findFiles(request!, pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: (last: NasFound) => last.next,
    enabled: online && request !== null,
    // A search over another place or of another kind starts afresh: files are not folders.
    placeholderData: (held, before) => (before?.queryKey[2] === (request?.cwd ?? "") && before.queryKey[3] === (request?.kind ?? "") ? held : undefined),
    refetchInterval: (query) => (lastOf(query.state.data?.pages)?.indexing === true ? INDEXING_MS : false),
    staleTime: 2_000,
    gcTime: 30_000,
    retry: false,
  });
  const entries = useMemo(() => {
    const byPath = new Map((request === null ? [] : (found.data?.pages ?? [])).flatMap((page) => page.entries.map((entry) => [entry.path, entry] as const)));
    return [...byPath.values()];
  }, [found.data, request === null]);
  const status = request === null ? "ready" : !online ? "offline" : found.isError ? "failed" : found.data === undefined ? "loading" : "ready";
  const last = lastOf(found.data?.pages);
  const indexing = request !== null && last?.indexing === true;
  return {
    entries,
    status,
    settled: status !== "loading" && !found.isPlaceholderData,
    looking: status === "loading" || (status === "ready" && request !== null && (found.isPlaceholderData || indexing)),
    indexing,
    read: indexing && typeof last?.indexing_read === "number" && typeof last.indexing_found === "number" && last.indexing_found > 0 ? Math.min(1, last.indexing_read / last.indexing_found) : null,
    error: found.error,
    loadMore: () => {
      if (found.hasNextPage && !found.isFetchingNextPage && !found.isPlaceholderData) {
        void found.fetchNextPage();
      }
    },
  };
}
