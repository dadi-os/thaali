import { useState } from "react";
import type { NasWebTree, NasWebWorkspace } from "../../../types/nas";
import { workspacesOf } from "../tree";

/** Where the chosen workspace is kept on this device between launches. */
export const SELECTED_KEY = "thaali.webWorkspace";

/** The user's workspace the sidebar shows tabs for: the chosen one if it still exists, else the first. Agents' workspaces are never chosen here. */
export function selectedWorkspace(tree: NasWebTree, chosen: string | null): string | null {
  const mine = workspacesOf(tree);
  return mine.find((workspace) => workspace.id === chosen)?.id ?? mine[0]?.id ?? null;
}

/** The agent's workspace shown while the Agents list is open: the one picked if it is still live, else the first live one. */
export function selectedAgentWorkspace(live: readonly NasWebWorkspace[], picked: string | null): string | null {
  return live.find((workspace) => workspace.id === picked)?.id ?? live[0]?.id ?? null;
}

/** The chosen workspace, saved on this device when it changes; and whether the Agents list is open, which is a look at the moment and is not kept. */
export function useSidebarChoices() {
  const [chosen, setChosen] = useState<string | null>(() => localStorage.getItem(SELECTED_KEY));
  const [pickedAgent, pickAgent] = useState<string | null>(null);
  const [agents, setAgents] = useState(false);
  return {
    chosen,
    choose: (id: string) => {
      setChosen(id);
      localStorage.setItem(SELECTED_KEY, id);
    },
    pickedAgent,
    pickAgent,
    agents,
    setAgents,
  };
}
