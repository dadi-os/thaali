import type { PromptInput } from "../../../contexts/prompts";
import { requestWords } from "./bars";
import type { PermissionAsk } from "./store";

/** How long the offer to save a login stays up before it goes as Not now. */
export const LOGIN_OFFER_MS = 20_000;

/** The prompt key of a tab's offer to save a login. */
export const loginKey = (tab: string) => `web-login-${tab}`;
/** The prompt key of a tab's permission request. */
export const permissionKey = (tab: string) => `web-permission-${tab}`;

/** The prompt key of a tab's passkey sign-in. */
export const passkeyKey = (tab: string) => `web-passkey-${tab}`;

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

/** A page's permission request. It stays until answered: the page is waiting, and gets its answer where it stands. Leaving it unanswered refuses the page this once. */
export function permissionPrompt(ask: PermissionAsk, tab: string, answers: { answer: (allowed: boolean) => void; dropped: () => void }): PromptInput {
  return {
    key: permissionKey(tab),
    title: `${ask.origin.replace(/^https?:\/\//, "")} wants to ${requestWords(ask.permissions)}`,
    actions: [
      { label: "Allow", fill: true, run: () => answers.answer(true) },
      { label: "Block", run: () => answers.answer(false) },
    ],
    onDismiss: answers.dropped,
  };
}

/** A Chaavi login whose passkey can answer a page's request: the item, and the account the passkey names. */
export type PasskeyChoice = { item: string; name: string; account: string };

/**
 * A page's passkey sign-in, asked under the address bar. It stays until answered: the page is waiting. One button per Chaavi passkey the site would take
 * (the account it names, or the item's name); Not now, or leaving it, refuses the request so the site offers its other ways to sign in.
 */
export function passkeyPrompt(site: string, choices: PasskeyChoice[], tab: string, answers: { use: (item: string) => void; refuse: () => void }): PromptInput {
  const [only] = choices;
  const single = choices.length === 1 && only !== undefined;
  return {
    key: passkeyKey(tab),
    module: "chaavi",
    title: `Sign in to ${site} with a passkey?`,
    ...(single ? { body: only.account === "" ? only.name : `${only.name} · ${only.account}` } : {}),
    actions: [
      ...choices.map((choice, i) => ({ label: single ? "Use passkey" : choice.account === "" ? choice.name : choice.account, fill: i === 0, run: () => answers.use(choice.item) })),
      { label: "Not now", run: answers.refuse },
    ],
    onDismiss: answers.refuse,
  };
}

/** How many logins a new passkey is offered to besides a new one: the prompt is a row of buttons. */
const HOMES_SHOWN = 2;

/**
 * A page's request to make a passkey, asked under the address bar. It stays until answered: the page is waiting. The passkey goes on a Chaavi login of
 * the site that has none yet (one button each, the first `HOMES_SHOWN`) or on a new login; Not now, or leaving it, refuses the request.
 */
export function passkeySavePrompt(site: string, account: string, homes: { item: string; name: string }[], tab: string, answers: { into: (item: string) => void; fresh: () => void; refuse: () => void }): PromptInput {
  const shown = homes.slice(0, HOMES_SHOWN);
  return {
    key: passkeyKey(tab),
    module: "chaavi",
    title: `Save a passkey for ${site} in Chaavi?`,
    ...(account === "" ? {} : { body: account }),
    actions: [
      ...shown.map((home, i) => ({ label: `Add to ${home.name}`, fill: i === 0, run: () => answers.into(home.item) })),
      { label: "New login", fill: shown.length === 0, run: answers.fresh },
      { label: "Not now", run: answers.refuse },
    ],
    onDismiss: answers.refuse,
  };
}
