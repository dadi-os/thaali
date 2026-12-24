import { isTextMediaType } from "../../../../shared/lib/content/attachments";

/** How the viewer shows a file. */
export type ViewKind =
  | "image"
  | "video"
  | "audio"
  | "pdf"
  | "docx"
  | "sheet"
  | "pptx"
  | "archive"
  | "notebook"
  | "markdown"
  | "text"
  | "binary";

/** The file's extension (or its whole name when it has none, e.g. Dockerfile), lowercased. */
export function extensionOf(filename: string): string {
  const lower = filename.toLowerCase();
  return lower.includes(".") ? lower.slice(lower.lastIndexOf(".") + 1) : lower;
}

/** Extensions that name their kind whatever media type the file was stored with, since office and archive files are often typed `application/octet-stream` or a vendor type. */
const BY_EXTENSION: Record<string, ViewKind> = {
  md: "markdown",
  markdown: "markdown",
  pdf: "pdf",
  docx: "docx",
  xlsx: "sheet",
  xlsm: "sheet",
  xls: "sheet",
  ods: "sheet",
  csv: "sheet",
  tsv: "sheet",
  pptx: "pptx",
  zip: "archive",
  jar: "archive",
  tar: "archive",
  gz: "archive",
  tgz: "archive",
  ipynb: "notebook",
  mp4: "video",
  m4v: "video",
  mov: "video",
  webm: "video",
  ogv: "video",
  mp3: "audio",
  m4a: "audio",
  wav: "audio",
  ogg: "audio",
  oga: "audio",
  opus: "audio",
  flac: "audio",
  aac: "audio",
  svg: "image",
  ico: "image",
  heic: "image",
  heif: "image",
  avif: "image",
  webp: "image",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
};

/** Which body the viewer renders for a file: its extension first, then its media type. */
export function viewKind(mediaType: string, filename: string): ViewKind {
  const named = Object.prototype.hasOwnProperty.call(
    BY_EXTENSION,
    extensionOf(filename),
  )
    ? BY_EXTENSION[extensionOf(filename)]
    : undefined;
  if (named !== undefined) {
    return named;
  }
  if (mediaType.startsWith("image/")) {
    return "image";
  }
  if (mediaType.startsWith("video/")) {
    return "video";
  }
  if (mediaType.startsWith("audio/")) {
    return "audio";
  }
  if (mediaType === "application/pdf") {
    return "pdf";
  }
  if (mediaType === "text/markdown") {
    return "markdown";
  }
  return isTextMediaType(mediaType) ? "text" : "binary";
}
