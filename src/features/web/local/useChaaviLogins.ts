import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { note } from "../../../contexts/note";
import { closePrompt, showPrompt } from "../../../contexts/prompts";
import { pushToast } from "../../../contexts/toasts";
import { chaavi } from "../../../shared/api";
import { CHAAVI_ITEMS_KEY } from "../../../shared/api/chaavi";
import { browserEngine } from "../../../shared/desktop/browser";
import { logLine } from "../../../shared/lib/log";
import { failureWords } from "../data/useWebActions";
import { confirmOwner } from "../../../shared/desktop/owner";
import { holdsPasskey, passkeyHomes, passkeyItems, saveDecision } from "./logins";
import { type LoginAsk, loginKey, loginPrompt, passkeyKey, passkeyPrompt, passkeySavePrompt } from "./notices";
import { clearOffer, clearPasskeyAsk, lastFilledOf, neverSaveFor, neverSavedHosts, offerOf, passkeyAskOf } from "./store";

/**
 * Chaavi's part in a local tab's sign-ins, apart from filling, which only the person starts (`fill.ts`). A login the page submitted and moved on from is
 * offered for saving, or for updating the item it belongs to, only when Chaavi does not hold it already (`saveDecision`, and the password compared in this
 * device's process).
 * A passkey sign-in the page asks for is offered the Chaavi passkeys the site would take (`passkeyItems`); the one chosen is used after this computer's
 * owner check, and with none to offer, or none chosen, the page is told no so the site shows its other ways to sign in. A page asking to make a passkey
 * is offered the site's logins that hold none (`passkeyHomes`) or a new login; after the owner check the engine makes the key and Chaavi keeps it before
 * the page hears of it. A passkey Chaavi did not keep fails the page's request.
 * `ours` is false for a tab an agent made: its passkey requests are refused.
 */
export function useChaaviLogins({ tab, url, ours }: { tab: string; url: string; ours: boolean }): void {
  const engine = browserEngine();
  const queryClient = useQueryClient();
  const page = useRef(url);
  page.current = url;
  const offer = offerOf(tab);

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
    const { op, rpId, request } = passkeyAsk;
    const failed = (title: string) => (error: unknown) => pushToast({ key: "web-passkey", tone: "error", title, body: failureWords(error) });
    const told = (answer: Promise<void>) => void answer.catch((error) => logLine("warn", `passkey refusal: ${failureWords(error)}`));
    const refuse = () => {
      clearPasskeyAsk(tab);
      told(op === "get" ? engine.answerPasskey(tab, request) : engine.makePasskey(tab, request, { to: "refuse" }));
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
    // The page gets its new passkey only once Chaavi keeps it; when it was not made or not kept the page's request has failed, and the toast says why.
    const keep = (where: { to: "item"; item: string } | { to: "new"; name: string }) => {
      clearPasskeyAsk(tab);
      void confirmOwner(`save a passkey for ${rpId}`)
        .then(
          () => engine.makePasskey(tab, request, where),
          (error) => engine.makePasskey(tab, request, { to: "refuse" }).then(() => Promise.reject(error)),
        )
        .then(() => {
          void queryClient.invalidateQueries({ queryKey: CHAAVI_ITEMS_KEY });
          note("Passkey saved to Chaavi");
        }, failed("Couldn’t save the passkey"));
    };
    void (async () => {
      const { items } = await chaavi.listItems();
      if (!current) {
        return;
      }
      if (op === "create") {
        if (holdsPasskey(passkeyAsk, items)) {
          clearPasskeyAsk(tab);
          told(engine.makePasskey(tab, request, { to: "held" }));
          pushToast({ key: "web-passkey", tone: "info", title: `Chaavi already holds this account’s passkey for ${rpId}`, body: "The page was told so. Sign in with it instead." });
          return;
        }
        const homes = passkeyHomes(page.current, passkeyAsk.userName, items).map((item) => ({ item: item.id, name: item.name }));
        showPrompt(passkeySavePrompt(rpId, passkeyAsk.userName, homes, tab, { into: (item) => keep({ to: "item", item }), fresh: () => keep({ to: "new", name: rpId }), refuse }));
        return;
      }
      const choices = passkeyItems(passkeyAsk, items);
      if (choices.length === 0) {
        refuse();
        pushToast({ key: "web-passkey", tone: "info", title: `Chaavi holds no passkey for ${rpId}`, body: "The page was told no. Use another method, such as a password or a code." });
        return;
      }
      showPrompt(passkeyPrompt(rpId, choices.map((item) => ({ item: item.id, name: item.name, account: item.login.passkeys[0]?.userName ?? item.login.username ?? "" })), tab, { use, refuse }));
    })().catch((error) => {
      refuse();
      failed("Couldn’t ask Chaavi about a passkey")(error);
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
