import { BOX_HOME, baseName } from "../../../../shared/lib/content/fileLink";

/**
 * What a typed query asks for, as text to match against a path relative to `root`: the root's own name in front
 * (`thaali/src/co`, as the address reads), `~/` for the home, or an absolute path inside the root all come down to the
 * part under the root. Anything else is matched as typed.
 */
export function finderQuery(root: string, typed: string): string {
  const text = typed.trim();
  const name = baseName(root);
  const absolute = text.startsWith("~/") ? `${BOX_HOME}/${text.slice(2)}` : text === "~" ? BOX_HOME : text;
  if (absolute.startsWith("/")) {
    if (absolute === root || absolute === `${root}/`) {
      return "";
    }
    if (absolute.startsWith(`${root}/`)) {
      return absolute.slice(root.length + 1);
    }
    return absolute.replace(/^\/+/, "");
  }
  return text === name || text === `${name}/` ? "" : text.startsWith(`${name}/`) ? text.slice(name.length + 1) : text;
}
