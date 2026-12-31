import type { Carried } from "../../../shared/interaction/drag";
import { baseName, fileMarkdownLink } from "../../../shared/lib/content/fileLink";
import type { NasFileEntry } from "../../../types/nas";

/** What a carried file or folder of the box is, for the targets that take one: a folder (it moves in), the sidebar (it opens as a tab). */
export type CarriedFile = { path: string; folder: boolean; entry?: NasFileEntry };

/**
 * A file or folder of the box as a thing to carry (see `shared/interaction/drag`): a folder row takes it in, the sidebar opens it as a tab, and a composer or
 * an agent takes it as a link.
 */
export function carriedFile(path: string, folder: boolean, entry?: NasFileEntry): Carried {
  const label = baseName(path);
  return { kind: "file", id: path, label, link: { label, markdown: fileMarkdownLink(path, folder) }, data: { path, folder, ...(entry === undefined ? {} : { entry }) } satisfies CarriedFile };
}

/** The file a carried thing is, or null when it is something else. */
export function fileOf(carried: Carried): CarriedFile | null {
  return carried.kind === "file" ? (carried.data as CarriedFile) : null;
}

/** The `data-drop` key of a folder of the box, on its row and on the open folder's own space. */
export const folderDropKey = (path: string): string => `dir:${path}`;

/** The `data-drop` key of a row that stands for the folder it lies in (a file's row in the tree): what is dropped on it lands in that folder. */
export const besideDropKey = (folder: string): string => `beside:${folder}`;

/** Reads a file tab's `data-drop` key: the folder a drop lands in, and whether the row under the pointer is that folder itself. */
export function parseFolderDrop(key: string): { folder: string; self: boolean } | null {
  return key.startsWith("dir:") ? { folder: key.slice(4), self: true } : key.startsWith("beside:") ? { folder: key.slice(7), self: false } : null;
}
