import { createContext, useContext } from "react";
import type { ActionList } from "../../../../shared/interaction/actions";
import type { NasFileEntry, NasWebTab, NasWebViewState } from "../../../../types/nas";
import type { GitIndex } from "../git/status";
import type { Session } from "./session";

/** What the parts of one IDE tab share: its tab and session, the actions on entries and the ways to ask for the palettes. */
export type Ide = {
  tab: NasWebTab;
  session: Session;
  /** Whether dotfiles are listed, in the tree and in folders. */
  hidden: boolean;
  /** Closes the tab on this device once what is unsaved has been saved; its row stays. */
  close: () => void;
  /** The actions on an entry (null is the tree's own space); `at` is where they were asked from, which is where a rename is typed; `clicks` is set by a surface where a click opens the entry and a Cmd/Ctrl-click or middle click opens it in a new tab (the tree), which leave those rows out. */
  actionsFor: (entry: NasFileEntry | null, at?: "tree" | "header", clicks?: boolean) => ActionList;
  /** Keeps the name typed for {@link Session.naming} (it rejects with the reason the box gave), or leaves it. */
  naming: { submit: (name: string) => Promise<void>; cancel: () => void };
  /** Sends a failed upload again, or lets it go (see {@link Session.uploads}). */
  uploads: { retry: (id: string) => void; dismiss: (id: string) => void };
  /** Remembers where the tab's own file was left, once the view has been quiet for a moment. */
  saveView: (change: Partial<NasWebViewState>, now?: boolean) => void;
  /** The tab's own view state, read when it opened. */
  initialView: NasWebViewState | undefined;
  /** What git says about the tree's folder; null when it is in no repository or not yet known. */
  git: GitIndex | null;
};

export const IdeContext = createContext<Ide | null>(null);

/** The IDE tab the caller is part of. */
export function useIde(): Ide {
  const ide = useContext(IdeContext);
  if (ide === null) {
    throw new Error("useIde was called outside an IDE tab");
  }
  return ide;
}
