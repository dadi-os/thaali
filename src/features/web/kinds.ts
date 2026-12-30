import type { IconName } from "../../shared/ui/Icon";
import type { NasWebTab, NasWebTabKind } from "../../types/nas";
import { targetOf } from "./file/target";

/** What a tab can be opened as. A folder is a file tab whose path is a folder, and a kind of its own to the person. */
export type Kind = "web" | "file" | "folder" | "terminal";

/** What the app says and draws about one kind. The commands that reach a kind by name are the bar's (`command/grammar.ts`). */
export type KindInfo = {
  kind: Kind;
  icon: IconName;
  /** What one is called. */
  name: string;
};

/** Every kind. */
export const KINDS: readonly KindInfo[] = [
  { kind: "web", icon: "browser", name: "Web page" },
  { kind: "file", icon: "doc", name: "File" },
  { kind: "folder", icon: "folder", name: "Folder" },
  { kind: "terminal", icon: "terminal", name: "Terminal" },
];

/** What the app says about `kind`. */
export function infoOf(kind: Kind): KindInfo {
  return KINDS.find((info) => info.kind === kind)!;
}

/** The tabs that are none of {@link KINDS}; a `file` here is one that names no path. */
const OTHERS: Record<Exclude<NasWebTabKind, "web" | "terminal">, { icon: IconName; name: string }> = {
  new: { icon: "search", name: "New tab" },
  file: { icon: "doc", name: "File" },
  session: { icon: "pulse", name: "Helper session" },
  unsupported: { icon: "alert", name: "Unsupported tab" },
};

/** The kind an open tab is, null for what cannot be opened or linked by name: a new tab, a helper's session, a kind this app does not know, a file tab that names no path. */
export function kindOf(tab: Pick<NasWebTab, "kind" | "path">): Kind | null {
  if (tab.kind === "web" || tab.kind === "terminal") {
    return tab.kind;
  }
  if (tab.kind !== "file") {
    return null;
  }
  try {
    return targetOf(tab).folder ? "folder" : "file";
  } catch {
    return null;
  }
}

/** The icon and the name of a tab with nothing more specific to draw or say. */
export function plainOf(tab: Pick<NasWebTab, "kind" | "path">): { icon: IconName; name: string } {
  if (tab.kind === "web" || tab.kind === "terminal") {
    return tab.kind === "web" ? { icon: infoOf("web").icon, name: "Blank page" } : infoOf("terminal");
  }
  const kind = kindOf(tab);
  return kind === null ? OTHERS[tab.kind] : infoOf(kind);
}
