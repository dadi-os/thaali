import type { PromptInput } from "../../../contexts/prompts";
import { permissionWords } from "./bars";
import type { PermissionAsk } from "./store";

/** How long the offer to save a login stays up before it goes as Not now. */
export const LOGIN_OFFER_MS = 20_000;

/** The prompt key of a tab's offer to save a login. */
export const loginKey = (tab: string) => `web-login-${tab}`;
/** The prompt key of a tab's permission request. */
export const permissionKey = (tab: string) => `web-permission-${tab}`;

/** What a submitted login is offered as: a new item, or a new password for the item named. */
export type LoginAsk = { host: string; username: string } & ({ mode: "save" } | { mode: "update"; item: string });

/**
 * The question asked under the address bar after a page submits a login Chaavi does not hold, or one whose password differs from the item it belongs to.
 * Saving sends the password from this device's process straight to Chaavi; it never reaches this screen. Leaving it alone is Not now; Never for this site
 * is remembered on this device.
 */
export function loginPrompt(ask: LoginAsk, tab: string, answers: { save: () => void; later: () => void; never: () => void }): PromptInput {
  const who = ask.username === "" ? ask.host : `${ask.username} on ${ask.host}`;
  return {
    key: loginKey(tab),
    module: "chaavi",
    title: ask.mode === "update" ? "Update the password in Chaavi?" : "Save login to Chaavi?",
    body: ask.mode === "update" ? `${ask.item} · ${who}` : who,
    visibleMs: LOGIN_OFFER_MS,
    heldInFullscreen: true,
    actions: [
      { label: ask.mode === "update" ? "Update" : "Save", fill: true, run: answers.save },
      { label: "Not now", run: answers.later },
      { label: "Never for this site", run: answers.never },
    ],
    onDismiss: answers.later,
  };
}

/** A page's permission request. It stays until answered: the page is waiting, and Allow reloads it so the request is made again with the answer in place. */
export function permissionPrompt(ask: PermissionAsk, tab: string, answers: { answer: (allowed: boolean) => void; dropped: () => void }): PromptInput {
  return {
    key: permissionKey(tab),
    title: `${ask.origin.replace(/^https?:\/\//, "")} wants to ${permissionWords(ask.permission)}`,
    actions: [
      { label: "Allow", fill: true, run: () => answers.answer(true) },
      { label: "Block", run: () => answers.answer(false) },
    ],
    onDismiss: answers.dropped,
  };
}
