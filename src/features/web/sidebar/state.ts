import { useState } from "react";
import type { NasWebTree } from "../../../types/nas";
import { agentTabGroups, workspacesOf } from "../tree";

/** Where the chosen workspace is kept on this device between launches. */
export const SELECTED_KEY = "thaali.webWorkspace";

/**
 * The workspace the sidebar shows tabs for. An agent's workspace is shown only while it is live with a tab, chosen for this session only; when it goes (or its agent retires) the
 * view falls back, in the same pass, to the user's chosen workspace if it still exists, else the first.
 */
export function selectedWorkspace(tree: NasWebTree, chosen: string | null, agentChosen: string | null = null): string | null {
  if (agentChosen !== null && agentTabGroups(tree).some((group) => group.workspace.id === agentChosen)) {
    return agentChosen;
  }
  const mine = workspacesOf(tree);
  return mine.find((workspace) => workspace.id === chosen)?.id ?? mine[0]?.id ?? null;
}

/** The user's chosen workspace, saved on this device when it changes, and the agent workspace on show, which is kept for the session only; choosing either clears the other. */
export function useSidebarChoices() {
  const [chosen, setChosen] = useState<string | null>(() => localStorage.getItem(SELECTED_KEY));
  const [agentChosen, setAgentChosen] = useState<string | null>(null);
  return {
    chosen,
    agentChosen,
    choose: (id: string) => {
      setChosen(id);
      setAgentChosen(null);
      localStorage.setItem(SELECTED_KEY, id);
    },
    chooseAgent: (id: string) => setAgentChosen(id),
  };
}

/** Where the folders that are open are kept on this device between launches, as their ids joined by commas. */
export const OPEN_FOLDERS_KEY = "thaali.webFolders";

/** Which folders are open: closed until opened, remembered on this device. */
export function useOpenFolders() {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set((localStorage.getItem(OPEN_FOLDERS_KEY) ?? "").split(",").filter((id) => id !== "")));
  const set = (id: string, value: boolean) =>
    setOpen((held) => {
      if (held.has(id) === value) {
        return held;
      }
      const next = new Set(held);
      if (value) next.add(id);
      else next.delete(id);
      localStorage.setItem(OPEN_FOLDERS_KEY, [...next].join(","));
      return next;
    });
  return { isOpen: (id: string) => open.has(id), set, toggle: (id: string) => set(id, !open.has(id)) };
}
