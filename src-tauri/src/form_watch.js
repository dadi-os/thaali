// What the app is told of a page as it runs, in every frame: which sign-in form the top document shows, and that the page was pressed.
// It reads no values and sends none. Nothing here offers or fills anything: Chaavi fills a page only when the person asks (`fill_page.js`).
(() => {
  const top = window.top === window;
  const bind = (payload) => { const f = globalThis[__BINDING__]; if (typeof f === "function") f(JSON.stringify(payload)); };
  // A frame reports through the top document's own function, reachable only while every frame between is the same origin.
  const send = (payload) => {
    try {
      if (top) { bind(payload); return; }
      const relay = window.top.__dadiForm;
      if (relay && typeof relay.send === "function") relay.send(payload);
    } catch (e) { /* a cross-origin top is out of reach */ }
  };
  // The top document says which sign-in form the page shows (`login_form.js`), when it changes: on load, as a single-page app draws
  // its form, as a two-step sign-in moves from the username to the password, and as a same-origin frame below changes (it asks the top
  // to look again). The app tells a failed sign-in (the form is back, with a password field) from one that went through.
  const loginForm = __LOGIN_FORM__;
  let formShown = null, formTimer = 0, formAt = 0;
  const checkForm = () => {
    formTimer = 0;
    formAt = Date.now();
    let found;
    try { found = loginForm(document); } catch (e) { return; }
    const password = !!(found.password || found.current || found.fresh.length);
    const key = [found.kind || "", !!found.user, password].join("|");
    if (key === formShown) return;
    formShown = key;
    send({ t: "form", form: found.kind || "", user: !!found.user, password });
  };
  // At most about twice a second: the walk covers every element, and a busy page changes all the time.
  const recheck = () => { if (top && formTimer === 0) formTimer = setTimeout(checkForm, Math.max(150, 500 - (Date.now() - formAt))); };
  const watch = () => {
    if (top) recheck();
    else { try { const relay = window.top.__dadiForm; if (relay && typeof relay.recheck === "function") relay.recheck(); } catch (e) { /* a cross-origin top */ } }
  };
  const start = () => { new MutationObserver(watch).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["type", "style", "class", "hidden"] }); watch(); };
  if (document.documentElement) start(); else document.addEventListener("DOMContentLoaded", start, { once: true });
  window.addEventListener("load", watch);
  if (top) Object.defineProperty(window, "__dadiForm", { value: { send, recheck }, configurable: true });
  // A press on the page never reaches the app's own document, so the app is told of it (to put away an address being edited).
  window.addEventListener("pointerdown", (event) => { if (event.isTrusted) send({ t: "pagedown" }); }, true);
  // Nor does a turn of the wheel: the app is told, at most four times a second, to put away a menu it drew at the pointer.
  let wheelAt = 0;
  window.addEventListener("wheel", (event) => { if (event.isTrusted && Date.now() - wheelAt > 250) { wheelAt = Date.now(); send({ t: "pagescroll" }); } }, { capture: true, passive: true });
  // A press, or Enter or Space, in any frame: the app opens a window the page asks for right after it in front, and one nothing asked for behind.
  const pressed = (event) => { if (event.isTrusted) bind({ t: "press" }); };
  window.addEventListener("pointerdown", pressed, true);
  window.addEventListener("keydown", (event) => { if (!event.repeat && (event.key === "Enter" || event.key === " ")) pressed(event); }, true);
})();
