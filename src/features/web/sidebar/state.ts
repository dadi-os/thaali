import { useState } from "react";
import type { NasWebTree } from "../../../types/nas";
import { workspacesOf } from "../tree";

/** Where the chosen workspace is kept on this device between launches. */
export const SELECTED_KEY = "thaali.webWorkspace";

/** The user's workspace the sidebar shows tabs for: the chosen one if it still exists, else the first. Agents' workspaces are never chosen here. */
export function selectedWorkspace(tree: NasWebTree, chosen: string | null): string | null {
  const mine = workspacesOf(tree);
  return mine.find((workspace) => workspace.id === chosen)?.id ?? mine[0]?.id ?? null;
}

/** The chosen workspace, saved on this device when it changes; and whether the Agents area is open, which is a look at the moment and is not kept. */
export function useSidebarChoices() {
  const [chosen, setChosen] = useState<string | null>(() => localStorage.getItem(SELECTED_KEY));
  const [agents, setAgents] = useState(false);
  return {
    chosen,
    choose: (id: string) => {
      setChosen(id);
      localStorage.setItem(SELECTED_KEY, id);
    },
    agents,
    setAgents,
  };
}
