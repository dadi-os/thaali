// Login field detection. It runs in every frame of a page, finds the sign-in fields a person may want Chaavi's help with (a username or
// email, a password, a one-time code), also inside open shadow roots and in frames of the same origin, and tells the app which one has
// focus and where it is on the page, so the app can offer an inline suggestion beside it. It reads no values and sends none.
// Two-step sign-ins work because the field is looked at whenever it takes focus or appears in the document, not once per page.
(() => {
  const top = window.top === window;
  const bind = (payload) => { const f = globalThis[__BINDING__]; if (typeof f === "function") f(JSON.stringify(payload)); };
  // A frame reports through the top document's own function, reachable only while every frame between is the same origin: the fields of
  // a frame of another origin are not offered, because the app could not fill them either.
  const send = (payload) => {
    try {
      if (top) { bind(payload); return; }
      const relay = window.top.__dadiFields;
      if (relay && typeof relay.send === "function") relay.send(payload);
    } catch (e) { /* a cross-origin top is out of reach */ }
  };
  const TEXT = ["text", "email", "tel", ""];
  const NOT_LOGIN = /search|query|\bq\b|coupon|promo|captcha|zip|postal|city|address|phone.?number/i;
  const USER = /user(name)?|log-?in|e-?mail|account|net-?id|identifier|sign-?in|member|^id$/i;
  const classify = (el) => {
    if (!(el instanceof HTMLInputElement) || el.disabled || el.readOnly) return null;
    const type = (el.getAttribute("type") || "text").toLowerCase();
    const tokens = (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/);
    if (type === "password") return "password";
    if (tokens.includes("one-time-code")) return "otp";
    if (!TEXT.includes(type)) return null;
    if (tokens.includes("username") || tokens.includes("email")) return "username";
    const hint = [el.name, el.id, el.getAttribute("aria-label"), el.placeholder].join(" ");
    if (NOT_LOGIN.test(hint)) return null;
    if (type === "email" || USER.test(hint)) return "username";
    const root = el.getRootNode();
    return root && root.querySelector && root.querySelector("input[type=password]") ? "username" : null;
  };
  const deepActive = () => {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    return el;
  };
  // The field's box in the top document's coordinates, or null when a frame between is out of reach.
  const boxOf = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return null;
    let x = r.x, y = r.y, win = window;
    while (win !== win.top) {
      const frame = win.frameElement;
      if (!frame) return null;
      const f = frame.getBoundingClientRect();
      x += f.x; y += f.y;
      win = win.parent;
    }
    return { x: Math.round(x), y: Math.round(y), w: Math.round(r.width), h: Math.round(r.height) };
  };
  let shown = "";
  const consider = (el) => {
    const kind = el ? classify(el) : null;
    const box = kind === null ? null : boxOf(el);
    if (kind === null || box === null) {
      if (shown !== "") { shown = ""; send({ t: "field_blur" }); }
      return;
    }
    const key = kind + [box.x, box.y, box.w, box.h].join(",");
    if (key !== shown) { shown = key; send({ t: "field", kind, x: box.x, y: box.y, w: box.w, h: box.h }); }
  };
  document.addEventListener("focusin", (event) => consider(event.composedPath()[0]), true);
  document.addEventListener("focusout", () => setTimeout(() => consider(deepActive()), 0), true);
  // The top document also says which sign-in form the page shows (`login_form.js`), when it changes: on load, as a single-page app draws
  // its form, as a two-step sign-in moves from the username to the password, and as a same-origin frame below changes (it asks the top
  // to look again). The app fills a sign-in form from it, and tells a failed sign-in (the form is back) from one that went through.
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
  // A field that appears focused (autofocus, the second step of a sign-in replacing the first) and one that moves are caught by watching the document.
  let pending = 0;
  const watch = () => {
    if (pending === 0) pending = setTimeout(() => { pending = 0; consider(deepActive()); }, 120);
    if (top) recheck();
    else { try { const relay = window.top.__dadiFields; if (relay && typeof relay.recheck === "function") relay.recheck(); } catch (e) { /* a cross-origin top */ } }
  };
  const start = () => { new MutationObserver(watch).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["type", "style", "class", "hidden"] }); watch(); };
  if (document.documentElement) start(); else document.addEventListener("DOMContentLoaded", start, { once: true });
  window.addEventListener("scroll", watch, true);
  window.addEventListener("resize", watch);
  window.addEventListener("load", watch);
  // A press on the page never reaches the app's own document, so the app is told of it (to put away an address being edited).
  window.addEventListener("pointerdown", (event) => { if (event.isTrusted) send({ t: "pagedown" }); }, true);
  // A press, or Enter or Space, in any frame: the app opens a window the page asks for right after it in front, and one nothing asked for behind.
  const pressed = (event) => { if (event.isTrusted) bind({ t: "press" }); };
  window.addEventListener("pointerdown", pressed, true);
  window.addEventListener("keydown", (event) => { if (!event.repeat && (event.key === "Enter" || event.key === " ")) pressed(event); }, true);
  // While the app shows its suggestion it sets `__dadiFields.open` to the number of rows; the arrow keys then move in it, Enter takes the
  // highlighted one and Escape puts it away. The keys go to the app, which owns the highlight.
  let armed = false;
  const state = { open: 0, send, recheck };
  if (top) Object.defineProperty(window, "__dadiFields", { value: state, configurable: true });
  const live = () => (top ? state : window.top.__dadiFields);
  document.addEventListener("keydown", (event) => {
    let chip;
    try { chip = live(); } catch (e) { return; }
    if (!chip || !chip.open || !event.isTrusted || event.isComposing || shown === "") return;
    const keys = { ArrowDown: "down", ArrowUp: "up", Escape: "esc", Enter: "enter" };
    const key = keys[event.key];
    if (!key || (key === "enter" && !armed)) return;
    if (key === "down" || key === "up") armed = true;
    if (key === "esc") armed = false;
    event.preventDefault();
    event.stopImmediatePropagation();
    send({ t: "chipkey", key });
  }, true);
})();
