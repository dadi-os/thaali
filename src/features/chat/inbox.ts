import type { NasUploaded } from "../../types/nas";
import { fileMarkdownLink, inboxFolder } from "../../shared/lib/content/fileLink";
import type { DraftAttachment, DraftUpload } from "../../shared/lib/content/attachments";

/** Puts `file` in `folder` on the box and answers where it landed: `nas.uploadFile`. */
export type UploadFile = (folder: string, file: File) => Promise<NasUploaded>;

/** Thrown after every staged file was tried when some failed; each failed chip already holds its own error. */
export class UploadFailed extends Error {
  constructor(readonly failed: number) {
    super(failed === 1 ? "1 file did not upload" : `${failed} files did not upload`);
  }
}

/**
 * Upload every staged file that is not on the box yet to this month's Inbox, one after another, and report each
 * file's state as it changes. A file already uploaded by an earlier attempt is not sent again. Every file is tried.
 * @param report called with a draft's id and its new upload state
 * @returns the final box paths, in the drafts' order
 * @throws {UploadFailed} when any upload failed
 */
export async function uploadDrafts(
  drafts: DraftAttachment[],
  now: Date,
  upload: UploadFile,
  report: (id: number, state: DraftUpload) => void,
): Promise<string[]> {
  const folder = inboxFolder(now);
  const paths: string[] = [];
  let failed = 0;
  for (const draft of drafts) {
    if (draft.upload.state === "uploaded") {
      paths.push(draft.upload.path);
      continue;
    }
    report(draft.id, { state: "uploading" });
    try {
      const { path } = await upload(folder, draft.file);
      report(draft.id, { state: "uploaded", path });
      paths.push(path);
    } catch (err) {
      report(draft.id, { state: "failed", message: err instanceof Error ? err.message : String(err) });
      failed += 1;
    }
  }
  if (failed > 0) {
    throw new UploadFailed(failed);
  }
  return paths;
}

/** A message's text: one link per uploaded file on its own line, then what was typed (just the links when nothing was). */
export function messageWithLinks(paths: string[], typed: string): string {
  const links = paths.map((path) => fileMarkdownLink(path, false));
  return [...links, typed.trim()].filter((line) => line !== "").join("\n");
}
