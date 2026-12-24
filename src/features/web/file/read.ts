import { nas } from "../../../shared/api";
import { webErrorType } from "../../../shared/api/nas/web";
import type { Version } from "./doc";

/** The file changed between the box answering for its etag and its bytes arriving, twice running. */
export class FileMovedUnderReadError extends Error {
  constructor(path: string) {
    super(`${path} kept changing while it was read`);
    this.name = "FileMovedUnderReadError";
  }
}

/**
 * A text file and the etag that names exactly those bytes. Nas answers a file's etag only from `stat`, so the file is read between two stats and the read stands only when both agree; one retry, then it says so.
 * @throws ApiError from Nas, or {@link FileMovedUnderReadError}.
 */
export async function readVersion(path: string): Promise<Version> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const before = await nas.statFile(path);
    const text = await nas.getFileText(path);
    const after = await nas.statFile(path);
    if (before.etag !== undefined && before.etag === after.etag) {
      return { text, etag: after.etag };
    }
  }
  throw new FileMovedUnderReadError(path);
}

/** Whether Nas refused a write because the file is no longer the version the write named. */
export function isFileConflict(error: unknown): boolean {
  return webErrorType(error) === "file_conflict";
}
