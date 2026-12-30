// Login form detection: the one reading of a page's sign-in fields that the fill (`fill_page.js`), the page's form watcher (`form_watch.js`) and the
// save capture (`login_capture.js`) share, so each finds the same username and password. It is an expression, spliced into each
// script in place of `__LOGIN_FORM__`; it leaves no global.
// It looks at the visible inputs of `doc`, its open shadow roots and its frames of the same origin (another origin is out of reach).
// `kind` is "login" (one password, maybe a username), "username" (the first step of a two-step sign-in), "new" (a sign-up or a
// password change: `fresh` holds the new password and its confirmation, `current` the old one when the form asks for it) or null.
((doc) => {
  const TEXT = ["text", "email", "tel", ""];
  const NOT_LOGIN = /search|query|\bq\b|coupon|promo|captcha|zip|postal|city|address|phone.?number/i;
  const USER = /user(name)?|log-?in|e-?mail|account|net-?id|identifier|sign-?in|member|^id$/i;
  const view = (el) => el.ownerDocument.defaultView || window;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = view(el).getComputedStyle(el);
    return r.width > 4 && r.height > 4 && s.visibility !== "hidden" && s.display !== "none" && !el.disabled;
  };
  const collect = (root, out) => {
    for (const el of root.querySelectorAll("input")) out.push(el);
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) collect(el.shadowRoot, out);
      if (el.tagName === "IFRAME") { try { if (el.contentDocument) collect(el.contentDocument, out); } catch (e) { /* another origin */ } }
    }
    return out;
  };
  const type = (el) => (el.getAttribute("type") || "text").toLowerCase();
  const tokens = (el) => (el.getAttribute("autocomplete") || "").toLowerCase().split(/\s+/);
  const hint = (el) => [el.name, el.id, el.getAttribute("aria-label"), el.placeholder].join(" ");
  const before = (a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  const inputs = collect(doc, []).filter(visible);
  const passwords = inputs.filter((el) => type(el) === "password" && !el.readOnly);
  const texts = inputs.filter((el) => TEXT.includes(type(el)) && !tokens(el).includes("one-time-code"));
  const named = (el) => tokens(el).some((t) => t === "username" || t === "email");
  const likely = (el) => named(el) || ((type(el) === "email" || USER.test(hint(el))) && !NOT_LOGIN.test(hint(el)));

  let kind = null, password = null, current = null, fresh = [];
  const marked = passwords.filter((el) => tokens(el).includes("new-password"));
  if (marked.length > 0) {
    kind = "new";
    fresh = marked;
    current = passwords.find((el) => tokens(el).includes("current-password")) || passwords.find((el) => !marked.includes(el)) || null;
  } else if (passwords.length >= 3) {
    kind = "new";
    [current, ...fresh] = passwords;
  } else if (passwords.length === 2) {
    // Two unmarked passwords: a sign-up repeats one value (or both are still empty), a change form holds the old one and the new one.
    kind = "new";
    if (passwords[0].value !== passwords[1].value) { current = passwords[0]; fresh = [passwords[1]]; } else { fresh = passwords; }
  } else if (passwords.length === 1) {
    kind = "login";
    password = passwords[0];
  }

  // The username: in the password's own form when it has one, before the password; the one the page names, else the one that reads
  // as a username, else the last text field before the password. With no password, only a field that reads as a username counts.
  const anchor = password || fresh[0] || current;
  let user = null;
  if (anchor) {
    const scoped = texts.filter((el) => before(el, anchor) && (!anchor.form || el.form === anchor.form));
    const pool = scoped.length > 0 ? scoped : texts.filter((el) => before(el, anchor));
    user = pool.find(named) || pool.find(likely) || [...pool].reverse().find((el) => !NOT_LOGIN.test(hint(el))) || null;
  } else {
    user = texts.find((el) => !el.readOnly && named(el)) || texts.find((el) => !el.readOnly && likely(el)) || null;
    if (user) kind = "username";
  }

  // Where the form sends what is typed: the page's own site, or (when this is set) another one.
  const form = (anchor || user || {}).form;
  let action = null;
  try { if (form && form.getAttribute("action")) action = new URL(form.action, doc.baseURI).hostname; } catch (e) { /* an unreadable action stays unknown */ }
  return { kind, user, password, current, fresh, action };
})
