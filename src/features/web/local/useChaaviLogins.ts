import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { note } from "../../../contexts/note";
import { closePrompt, showPrompt } from "../../../contexts/prompts";
import { pushToast } from "../../../contexts/toasts";
import { chaavi } from "../../../shared/api";
import { CHAAVI_ITEMS_KEY } from "../../../shared/api/chaavi";
import { browserEngine, fillLocal } from "../../../shared/desktop/browser";
import { logLine } from "../../../shared/lib/log";
import { failureWords } from "../data/useWebActions";
import { confirmOwner } from "../../../shared/desktop/owner";
import { autofillItem, passkeyItems, saveDecision } from "./logins";
import { type LoginAsk, loginKey, loginPrompt, passkeyKey, passkeyPrompt } from "./notices";
import { clearOffer, clearPasskeyAsk, lastFilledOf, neverSaveFor, neverSavedHosts, noteFilled, offerOf, onLoginForm, passkeyAskOf } from "./store";

const locked = (error: unknown) => /locked/i.test(failureWords(error));

/**
 * Chaavi's part in a local tab's sign-ins. A sign-in form the page shows (on load, as a single-page app draws it, at each step of a two-step sign-in) is filled
 * by itself when exactly one login covers the page (`autofillItem`), into its empty fields only and never submitted; a locked vault or several logins fill
 * nothing, and the Chaavi key stays the way to choose. A login the page submitted and moved on from is offered for saving, or for updating the item it
 * belongs to, only when Chaavi does not hold it already (`saveDecision`, and the password compared in this device's process).
 * A passkey sign-in the page asks for is offered the Chaavi passkeys the site would take (`passkeyItems`); the one chosen is used after this computer's
 * owner check, and with none to offer, or none chosen, the page is told no so the site shows its other ways to sign in.
 * `ours` is false for a tab an agent made: nothing is filled into it, and its passkey requests are refused.
 */
export function useChaaviLogins({ tab, url, ours }: { tab: string; url: string; ours: boolean }): void {
  const engine = browserEngine();
  const queryClient = useQueryClient();
  const page = useRef(url);
  page.current = url;
  /** The page and form last filled by itself, so a form that is reported again is not filled again. */
  const tried = useRef("");
  const offer = offerOf(tab);

  useEffect(
    () =>
      onLoginForm((from, form) => {
        if (from !== tab || !ours) {
          return;
        }
        if (form !== "login" && form !== "username") {
          // The form went (or the page navigated, which reports none first): the next one shown is filled again, even on the same address.
          tried.current = "";
          return;
        }
        const at = page.current;
        const key = `${at}\n${form}`;
        if (tried.current === key) {
          return;
        }
        tried.current = key;
        void (async () => {
          const item = autofillItem(at, (await chaavi.listItems()).items);
          if (item === null) {
            return;
          }
          const result = await fillLocal(tab, item.id, "login", new URL(at).hostname, true);
          if (result.filled.length > 0) {
            noteFilled(tab, item.id);
            logLine("info", `chaavi autofill: filled ${result.filled.join(", ")}`);
          }
        })().catch((error) => {
          if (!locked(error)) {
            logLine("warn", `chaavi autofill: ${failureWords(error)}`);
          }
        });
      }),
    [tab, ours],
  );

  const decline = () => void engine.dropLogin(tab).finally(() => clearOffer(tab));

  useEffect(() => {
    if (offer === undefined) {
      closePrompt(loginKey(tab));
      return undefined;
    }
    if (neverSavedHosts().includes(offer.host)) {
      decline();
      return undefined;
    }
    let current = true;
    const ask = (asked: LoginAsk, item?: string, setUsername?: boolean) => {
      const save = () =>
        engine.saveLogin(tab, item, setUsername).then(
          () => {
            clearOffer(tab);
            void queryClient.invalidateQueries({ queryKey: CHAAVI_ITEMS_KEY });
            note(asked.mode === "update" ? "Password updated in Chaavi" : "Saved to Chaavi");
          },
          (error) => pushToast({ key: "web-login-saved", tone: "error", title: asked.mode === "update" ? "Couldn’t update the login" : "Couldn’t save the login", body: failureWords(error) }),
        );
      showPrompt(loginPrompt(asked, tab, { save: () => void save(), later: decline, never: () => { neverSaveFor(offer.host); decline(); } }));
    };
    void (async () => {
      const decision = saveDecision(offer, (await chaavi.listItems()).items, lastFilledOf(tab));
      if (decision.kind === "check") {
        const holds = await engine.loginMatches(tab, decision.items.map((item) => item.id));
        if (!current) {
          return;
        }
        if (holds !== null || decision.update === null) {
          decline();
          return;
        }
        ask({ host: offer.host, username: offer.username, mode: "update", item: decision.update.name }, decision.update.id, decision.setUsername);
      } else if (current && decision.kind === "save") {
        ask({ host: offer.host, username: offer.username, mode: "save" });
      } else if (current) {
        decline();
      }
    })().catch((error) => {
      // Chaavi out of reach or locked: whether it holds the login cannot be told, so nothing is offered.
      logLine("warn", `save-login check: ${failureWords(error)}`);
      decline();
    });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offer?.host, offer?.username, offer?.change, tab]);

  const passkeyAsk = passkeyAskOf(tab);
  useEffect(() => {
    if (passkeyAsk === undefined) {
      closePrompt(passkeyKey(tab));
      return undefined;
    }
    const { rpId, request } = passkeyAsk;
    const failed = (title: string) => (error: unknown) => pushToast({ key: "web-passkey", tone: "error", title, body: failureWords(error) });
    const refuse = () => {
      clearPasskeyAsk(tab);
      void engine.answerPasskey(tab, request).catch((error) => logLine("warn", `passkey refusal: ${failureWords(error)}`));
    };
    if (!ours) {
      refuse();
      return undefined;
    }
    let current = true;
    const use = (item: string) => {
      clearPasskeyAsk(tab);
      void confirmOwner(`sign in to ${rpId} with a passkey`)
        .then(
          () => engine.answerPasskey(tab, request, item),
          (error) => engine.answerPasskey(tab, request).then(() => Promise.reject(error)),
        )
        .then(() => void queryClient.invalidateQueries({ queryKey: CHAAVI_ITEMS_KEY }), failed("Couldn’t use the passkey"));
    };
    void (async () => {
      const choices = passkeyItems(passkeyAsk, (await chaavi.listItems()).items);
      if (!current) {
        return;
      }
      if (choices.length === 0) {
        refuse();
        pushToast({ key: "web-passkey", tone: "info", title: `Chaavi holds no passkey for ${rpId}`, body: "The page was told no. Use another method, such as a password or a code." });
        return;
      }
      showPrompt(passkeyPrompt(rpId, choices.map((item) => ({ item: item.id, name: item.name, account: item.login.passkeys[0]?.userName ?? item.login.username ?? "" })), tab, { use, refuse }));
    })().catch((error) => {
      refuse();
      failed("Couldn’t ask Chaavi for a passkey")(error);
    });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passkeyAsk?.request, tab, ours]);

  useEffect(
    () => () => {
      closePrompt(loginKey(tab));
      closePrompt(passkeyKey(tab));
    },
    [tab],
  );
}
