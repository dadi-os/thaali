import { BOX_HOME, baseName } from "../../../../shared/lib/content/fileLink";
import { pathMatch } from "../../../../shared/lib/ux/fuzzy";

/** A place the address finder lists, with the characters of its shown text that matched. */
export type Found = { path: string; at: number[]; downstream: boolean };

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

/**
 * The places that match a query, best first. Places under `scope` (the folder the tab is in) come before every other
 * place, whatever their score: the finder looks down from where you are first. Within each, the fuzzy score decides
 * ({@link pathMatch}, matched against the path from `scope` for places under it and from `root` otherwise), a match that
 * reaches into the name beats one only in the folders above it, and the shorter path wins a tie. With nothing typed it
 * keeps the given order (recents first, then the newest).
 */
export function rankPlaces(paths: readonly string[], typed: string, root: string, scope: string): Found[] {
  const query = finderQuery(root, typed);
  const under = (path: string) => scope !== root && path.startsWith(`${scope}/`);
  if (query === "") {
    return paths.map((path) => ({ path, at: [], downstream: under(path) }));
  }
  const found: Array<Found & { score: number }> = [];
  for (const path of paths) {
    const downstream = under(path);
    const from = downstream ? scope : root;
    const relative = path.slice(from.length + 1);
    const match = pathMatch(query, relative) ?? (downstream ? pathMatch(query, path.slice(root.length + 1)) : null);
    if (match === null) {
      continue;
    }
    const nameStart = relative.length - baseName(path).length;
    const inName = match.at.some((at) => at >= nameStart);
    found.push({ path, at: [], downstream, score: match.score + (inName ? 6 : 0) });
  }
  return found
    .sort((a, b) => Number(b.downstream) - Number(a.downstream) || b.score - a.score || a.path.length - b.path.length)
    .map(({ path, downstream }) => {
      const relative = path.slice(root.length + 1);
      return { path, downstream, at: pathMatch(query, relative)?.at ?? [] };
    });
}
