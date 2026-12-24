import { nas } from "../../../../shared/api";
import { ApiError } from "../../../../shared/api/errors";
import type { NasFileEntry } from "../../../../types/nas";

/** How long a listing is trusted for completion: names change rarely while someone types a path. */
const TTL_MS = 20_000;

const cache = new Map<string, { at: number; entries: Promise<readonly NasFileEntry[]> }>();

/** The entries of a box folder for path completion, listed once and kept for a short while. A folder that does not exist has none (the path is still being typed); any other failure rejects and is not kept. */
export function listFolder(folder: string): Promise<readonly NasFileEntry[]> {
  const kept = cache.get(folder);
  if (kept !== undefined && Date.now() - kept.at < TTL_MS) {
    return kept.entries;
  }
  const entries = nas
    .listFiles(folder, true)
    .then((list): readonly NasFileEntry[] => list.entries)
    .catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 404) {
        return [];
      }
      throw error;
    });
  cache.set(folder, { at: Date.now(), entries });
  entries.catch(() => cache.delete(folder));
  return entries;
}
