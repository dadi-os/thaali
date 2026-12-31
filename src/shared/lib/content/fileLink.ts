/** The dadi home on the box: the root of the explorer and of every `file://` link. */
export const BOX_HOME = "/var/home/ankur";

/** The scheme a link to a file or folder on the box carries. */
export const FILE_SCHEME = "file://";

/** A parsed `file://` link. */
export type BoxLink = {
  /** The absolute path, with no trailing slash (except the root). */
  path: string;
  /** Whether the link ended in a slash, which marks a folder. */
  folder: boolean;
  /** The lines a `#L40` or `#L40-L52` anchor names (1-based, inclusive); absent without one. */
  line?: LineRange;
};

/** A range of lines of a file, 1-based and inclusive; a single line has `to` equal to `from`. */
export type LineRange = { from: number; to: number };

/** The anchor that names `line`: `#L40` for one line, `#L40-L52` for several. */
export function lineAnchor(line: LineRange): string {
  return line.to === line.from ? `#L${line.from}` : `#L${line.from}-L${line.to}`;
}

/** Reads `L40` or `L40-L52` (the text after `#`) as a range, the lines in order; null for anything else or a line below 1. */
export function parseLineAnchor(anchor: string): LineRange | null {
  const match = /^L(\d+)(?:-L(\d+))?$/.exec(anchor);
  if (match === null) {
    return null;
  }
  const from = Number(match[1]);
  const to = match[2] === undefined ? from : Number(match[2]);
  return from < 1 || to < 1 ? null : { from: Math.min(from, to), to: Math.max(from, to) };
}

/** The last segment of an absolute path. */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** The folder an absolute path is in; the home is its own parent, since nothing above it is listable. */
export function parentPath(path: string): string {
  return path === BOX_HOME || !path.startsWith(`${BOX_HOME}/`) ? BOX_HOME : path.slice(0, path.lastIndexOf("/"));
}

/** A box path as he writes it: the home is `~`. */
export function tilde(path: string): string {
  return path === BOX_HOME ? "~" : path.startsWith(`${BOX_HOME}/`) ? `~${path.slice(BOX_HOME.length)}` : path;
}

/** `path` joined with a child `name`. */
export function childPath(path: string, name: string): string {
  return `${path}/${name}`;
}

/** Every folder from the home down to `path`'s parent, outermost first; the home itself has none above it. */
export function ancestorsOf(path: string): string[] {
  const out: string[] = [];
  for (let p = parentPath(path); !out.includes(p); p = parentPath(p)) {
    out.unshift(p);
  }
  return out;
}

/** One path segment as it sits in a link: percent-encoded, with parentheses too, which would end a Markdown link early. */
function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/\(/g, "%28").replace(/\)/g, "%29");
}

/** The `file://` link target for `path`: each segment percent-encoded, a trailing slash for a folder, and the line anchor of `line` when given (a file only). */
export function fileHref(path: string, folder: boolean, line?: LineRange): string {
  const encoded = path.split("/").map(encodeSegment).join("/");
  return `${FILE_SCHEME}${encoded}${folder && !encoded.endsWith("/") ? "/" : ""}${line === undefined || folder ? "" : lineAnchor(line)}`;
}

/**
 * Parse a link target as {@link fileHref} writes it.
 * @returns null for anything that is not an absolute `file://` path, or that climbs with `..`
 */
export function parseFileHref(href: string): BoxLink | null {
  if (!href.startsWith(`${FILE_SCHEME}/`)) {
    return null;
  }
  const hash = href.indexOf("#");
  const raw = href.slice(FILE_SCHEME.length, hash < 0 ? undefined : hash);
  const line = hash < 0 ? null : parseLineAnchor(href.slice(hash + 1));
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const segments = decoded.split("/").filter((segment, i) => segment !== "" || i === 0);
  if (segments.some((segment) => segment === ".." || segment === ".")) {
    return null;
  }
  const folder = decoded.endsWith("/");
  const path = segments.join("/");
  return { path: path === "" ? "/" : path, folder, ...(line === null || folder ? {} : { line }) };
}

/** The Markdown link to `path` as a message carries it: its name as the text (brackets escaped, `:40-52` after it for a line range) and its {@link fileHref} as the target. */
export function fileMarkdownLink(path: string, folder: boolean, line?: LineRange): string {
  const name = baseName(path).replace(/[\\[\]]/g, "\\$&");
  const lines = line === undefined || folder ? "" : `:${line.to === line.from ? line.from : `${line.from}-${line.to}`}`;
  return `[${name}${lines}](${fileHref(path, folder, line)})`;
}

/** The Inbox folder Ankur's uploads land in for the month `now` falls in (local time), as `<home>/Inbox/<yyyy-mm>`. */
export function inboxFolder(now: Date): string {
  return `${BOX_HOME}/Inbox/${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}
