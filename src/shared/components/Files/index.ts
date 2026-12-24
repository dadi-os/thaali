/**
 * Files on the box and in messages: the file modal (the explorer opened at a box path, now only the composer's picker), the
 * inline link to a box file, and the one list of actions on files.
 *
 * Owns: how a file is previewed, and how a `file://` link looks and opens.
 *
 * Does not own: the Nas calls (shared/api/nas) or which path is open (contexts/files).
 */

export { FileLink, type FileLinkProps } from "./FileLink";
export { FileModal, type FileModalProps } from "./FileModal";
export { fileActions, type FileActionDeps } from "../../../features/web/file/fileActions";
export { useBoxEntries, type BoxEntries } from "./useBoxEntries";
