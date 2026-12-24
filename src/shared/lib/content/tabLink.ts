/** The scheme a link to an agent's browser tab carries: `tab://<id>`. */
export const TAB_SCHEME = "tab://";

/**
 * Parse a link target of the form `tab://<id>`.
 * @returns the tab id, or null for anything else (an empty id, a path, or another scheme)
 */
export function parseTabHref(href: string): string | null {
  if (!href.startsWith(TAB_SCHEME)) {
    return null;
  }
  let id: string;
  try {
    id = decodeURIComponent(href.slice(TAB_SCHEME.length));
  } catch {
    return null;
  }
  return id === "" || /[/?#\s]/.test(id) ? null : id;
}
