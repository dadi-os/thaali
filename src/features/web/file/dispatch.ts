import { extensionOf, viewKind, type ViewKind } from "./viewers/kinds";

/** The most text the tab opens, in bytes; past it the tab says so and offers the file's bytes instead of stalling the window. */
export const TEXT_MAX_BYTES = 2 * 1024 * 1024;

/** How the tab shows one file. */
export type Surface =
  | { body: "text"; kind: ViewKind; ext: string; editable: true; renders: "none" | "markdown" | "image" | "sheet" | "page" }
  | { body: "rendered"; kind: ViewKind; editable: false }
  | { body: "info"; kind: "binary"; editable: false };

/** Text files that also have a rendered form, which the tab shows in place of the text when asked: Markdown, SVG, the delimited tables and HTML pages. */
const RENDERED_TEXT: Record<string, "markdown" | "image" | "sheet" | "page"> = { md: "markdown", markdown: "markdown", svg: "image", csv: "sheet", tsv: "sheet", html: "page", htm: "page" };

/** Which body the tab draws for a file: the editor over its text (with a rendered form where it has one), a viewer for the formats that are not text, or the file's info when nothing can show it. */
export function surfaceOf(mediaType: string, name: string): Surface {
  const kind = viewKind(mediaType, name);
  const ext = extensionOf(name);
  const renders = Object.prototype.hasOwnProperty.call(RENDERED_TEXT, ext) ? RENDERED_TEXT[ext]! : "none";
  if (kind === "text" || kind === "markdown" || renders !== "none") {
    return { body: "text", kind, ext, editable: true, renders };
  }
  return kind === "binary" ? { body: "info", kind, editable: false } : { body: "rendered", kind, editable: false };
}
