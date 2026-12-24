import { useMemo } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { isMeshOnline, nas } from "../../api";
import { useConnection } from "../../hooks/useConnection";
import { BOX_HOME } from "../../lib/content/fileLink";
import type { NasGlob } from "../../../types/nas";

/** How many of the newest paths a search covers; Nas answers newest first. */
export const BOX_SEARCH_LIMIT = 5000;

/** Paths nobody opens on purpose: dot folders (the trash, caches) and dependencies. */
export function isNoise(path: string): boolean {
  return path.slice(BOX_HOME.length + 1).split("/").some((segment) => segment.startsWith(".") || segment === "node_modules");
}

/** The box's files and folders for a search field, as `useBoxEntries` reads them. */
export type BoxEntries = {
  /** Every listed path under the home worth offering, newest first. */
  entries: NasGlob["entries"];
  /** Nas cut its answer at the limit. */
  truncated: boolean;
  /** `offline` while the mesh is out of reach, `loading` until the first answer, `failed` with `error` when Nas refused, else `ready`. */
  status: "offline" | "loading" | "failed" | "ready";
  error: unknown;
};

/**
 * The files and folders under the box home, newest first, read once and shared by every search field (quick open, the new tab page, the `@` link menu): one glob, cached for 30 s.
 * With `enabled` false nothing is asked and whatever is cached is returned.
 */
export function useBoxEntries(enabled = true): BoxEntries {
  const { state: connection } = useConnection();
  const online = isMeshOnline(connection);
  const found: UseQueryResult<NasGlob> = useQuery({ queryKey: ["nas", "glob", "palette", BOX_HOME], queryFn: ({ signal }) => nas.globFiles("**/*", BOX_HOME, BOX_SEARCH_LIMIT, signal), enabled: online && enabled, staleTime: 30_000, retry: false });
  const entries = useMemo(() => (found.data?.entries ?? []).filter((entry) => !isNoise(entry.path)), [found.data]);
  const status = !online ? "offline" : found.isError ? "failed" : found.data === undefined ? "loading" : "ready";
  return { entries, truncated: found.data?.truncated ?? false, status, error: found.error };
}
