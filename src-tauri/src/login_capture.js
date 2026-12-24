// Passkeys: this build is ad-hoc signed and holds no Apple entitlement for the platform authenticator, so a page that asks for one would wait
// on a prompt that never comes. Every frame answers the way a browser without one does, at once: no platform authenticator, no conditional
// mediation, and a WebAuthn request refused with NotAllowedError so the site falls back to its other methods. The top frame is told, to say so.
(() => {
  const refuse = () => {
    try { (window.top === window ? window : window.top).postMessage({ __dadiPasskey: true }, "*"); } catch (e) { /* cross-origin top: the notice is lost, the refusal is not */ }
    return Promise.reject(new DOMException("Passkeys are not available in Dadi.", "NotAllowedError"));
  };
  try {
    if (window.PublicKeyCredential) {
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = () => Promise.resolve(false);
      PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(false);
    }
    if (navigator.credentials) {
      const get = navigator.credentials.get.bind(navigator.credentials);
      const create = navigator.credentials.create.bind(navigator.credentials);
      navigator.credentials.get = (options) => (options && options.publicKey ? refuse() : get(options));
      navigator.credentials.create = (options) => (options && options.publicKey ? refuse() : create(options));
    }
  } catch (e) { /* a page that froze these objects keeps its own behaviour */ }
})();
(() => {
  if (window.top !== window) return;
  // The binding is added through DevTools after the first document starts, so it is looked up at the moment of use.
  const bind = (payload) => { const f = globalThis[__BINDING__]; if (typeof f === "function") f(payload); };
  let last = "";
  window.addEventListener("message", (event) => { if (event.data && event.data.__dadiPasskey === true) bind(JSON.stringify({ t: "passkey" })); });
  // The fields are read the way the fill reads them (`login_form.js`). A sign-in sends its username and password; a sign-up its new
  // password (the repeats must agree); a change form its new password, marked `change`, for the login it belongs to.
  const loginForm = __LOGIN_FORM__;
  let watching = 0;
  const capture = () => {
    let found;
    try { found = loginForm(document); } catch (e) { return; }
    let password = null, change = false;
    if (found.kind === "login" && found.password && found.password.value !== "") {
      password = found.password;
    } else if (found.kind === "new" && found.fresh.length > 0 && found.fresh[0].value !== "") {
      if (found.fresh.some((el) => el.value !== found.fresh[0].value)) return;
      password = found.fresh[0];
      change = found.current !== null;
    }
    if (password === null) return;
    const user = found.user ? found.user.value.trim() : "";
    const key = location.hostname + "\n" + user + "\n" + password.value + "\n" + change;
    if (key === last) return;
    last = key;
    bind(JSON.stringify({ t: "login", host: location.hostname, username: user, password: password.value, change }));
    // A page that signs in without navigating (a single-page app) shows it by taking the form away: once the password field is gone and no
    // other has taken its place, the app is told. A form that stays (a wrong password) is not a sign-in that went through.
    clearInterval(watching);
    const until = Date.now() + 20000;
    watching = setInterval(() => {
      if (Date.now() > until) { clearInterval(watching); last = ""; return; }
      const r = password.isConnected ? password.getBoundingClientRect() : null;
      if (r !== null && r.width > 4 && r.height > 4) return;
      let again;
      try { again = loginForm(document); } catch (e) { return; }
      if (again.password || again.fresh.length) return;
      clearInterval(watching);
      last = "";
      bind(JSON.stringify({ t: "login_done" }));
    }, 400);
  };
  document.addEventListener("submit", capture, true);
  document.addEventListener("click", (event) => {
    const el = event.target instanceof Element ? event.target.closest("button, input[type=submit], [role=button]") : null;
    if (el) capture();
  }, true);
  document.addEventListener("keydown", (event) => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) capture(); }, true);

  // Whether the page is making sound: a media element playing unmuted, or a running AudioContext.
  const contexts = new Set();
  const Native = window.AudioContext;
  if (Native) {
    window.AudioContext = class extends Native { constructor(...a) { super(...a); contexts.add(this); } };
  }
  const audible = () => [...document.querySelectorAll("video, audio")].some((m) => !m.paused && !m.ended && !m.muted && m.volume > 0 && m.readyState > 2) || [...contexts].some((c) => c.state === "running");
  let was = false;
  setInterval(() => { const now = audible(); if (now !== was) { was = now; bind(JSON.stringify({ t: "audio", playing: now })); } }, 1000);
})();
