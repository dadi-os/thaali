import { useState } from "react";
import type { NasWebTree } from "../../../types/nas";
import { groupsOf, workspacesOf } from "../tree";

/** Where the chosen workspace is kept on this device between launches. */
export const SELECTED_KEY = "thaali.webWorkspace";
/** Where the collapsed groups are kept on this device. */
export const COLLAPSED_KEY = "thaali.webCollapsed";

function loadList(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

/** The workspace the sidebar shows tabs for: the chosen one if it still exists, else the first of the first group that has one. */
export function selectedWorkspace(tree: NasWebTree, chosen: string | null): string | null {
  if (chosen !== null && tree.workspaces.some((workspace) => workspace.id === chosen)) {
    return chosen;
  }
  for (const group of groupsOf(tree)) {
    const first = workspacesOf(tree, group.id)[0];
    if (first !== undefined) {
      return first.id;
    }
  }
  return null;
}

/** The chosen workspace and the collapsed groups, each saved on this device when it changes. */
export function useSidebarChoices() {
  const [chosen, setChosen] = useState<string | null>(() => localStorage.getItem(SELECTED_KEY));
  const [collapsed, setCollapsed] = useState<string[]>(() => loadList(COLLAPSED_KEY));
  return {
    chosen,
    choose: (id: string) => {
      setChosen(id);
      localStorage.setItem(SELECTED_KEY, id);
    },
    collapsed,
    isCollapsed: (group: string) => collapsed.includes(group),
    toggleGroup: (group: string, to?: boolean) => {
      const next = (to ?? !collapsed.includes(group)) ? [...collapsed.filter((id) => id !== group), group] : collapsed.filter((id) => id !== group);
      setCollapsed(next);
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
    },
  };
}
