/** The scheme a link to a tab carries: `tab://<id>`. */
export const TAB_SCHEME = "tab://";

/** The `tab://` link target for the tab `id`. */
export function tabHref(id: string): string {
  return `${TAB_SCHEME}${encodeURIComponent(id)}`;
}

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
