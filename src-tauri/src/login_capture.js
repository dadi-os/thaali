// Passkeys. The only passkeys this build can use are the ones Chaavi holds (`passkey.rs`): it is ad hoc signed, so it has no Apple entitlement for
// iCloud Keychain, and the engine as embedded draws no prompt for a security key or a phone. A sign-in request from the top page is told to the app
// and waits here; when the person picks a Chaavi passkey the app loads it into the engine and the request goes on to the engine's own WebAuthn, and
// otherwise it is refused with NotAllowedError, as a dismissed prompt is, so the site falls back to its other methods. Refused at once, the way a
// browser without an authenticator answers: making a passkey (Chaavi cannot store one yet), a request in a frame, and conditional mediation.
(() => {
  const tell = (payload) => { const f = globalThis[__BINDING__]; if (typeof f !== "function") return false; f(JSON.stringify(payload)); return true; };
  const refused = () => new DOMException("No passkey was used.", "NotAllowedError");
  const base64 = (source) => { const bytes = source instanceof ArrayBuffer ? new Uint8Array(source) : new Uint8Array(source.buffer, source.byteOffset, source.byteLength); let text = ""; for (const b of bytes) text += String.fromCharCode(b); return btoa(text); };
  const waiting = new Map();
  let made = 0;
  if (window.top === window) {
    window.addEventListener(__BINDING__ + ":passkey", (event) => {
      const answer = event.detail && waiting.get(event.detail.id);
      if (answer) { waiting.delete(event.detail.id); answer(event.detail.proceed === true); }
    });
  }
  const signIn = (options, native) => {
    const key = options.publicKey;
    if (window.top !== window || options.mediation === "conditional") return Promise.reject(refused());
    let asked;
    try {
      asked = { t: "passkey", op: "get", id: String(++made), rp: typeof key.rpId === "string" ? key.rpId : location.hostname, allow: (key.allowCredentials || []).map((c) => base64(c.id)) };
    } catch (e) { return Promise.reject(new TypeError("The passkey request is not valid.")); }
    if (!tell(asked)) return Promise.reject(refused());
    return new Promise((resolve, reject) => {
      const over = () => { waiting.delete(asked.id); tell({ t: "passkey_done" }); };
      if (options.signal) options.signal.addEventListener("abort", () => { if (waiting.has(asked.id)) { over(); reject(options.signal.reason); } });
      waiting.set(asked.id, (proceed) => {
        if (!proceed) { over(); reject(refused()); return; }
        native(options).then(resolve, reject).finally(over);
      });
    });
  };
  try {
    if (window.PublicKeyCredential) {
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = () => Promise.resolve(false);
      PublicKeyCredential.isConditionalMediationAvailable = () => Promise.resolve(false);
    }
    if (navigator.credentials) {
      const get = navigator.credentials.get.bind(navigator.credentials);
      const create = navigator.credentials.create.bind(navigator.credentials);
      navigator.credentials.get = (options) => (options && options.publicKey ? signIn(options, get) : get(options));
      navigator.credentials.create = (options) => {
        if (!options || !options.publicKey) return create(options);
        if (window.top === window) tell({ t: "passkey", op: "create", rp: options.publicKey.rp && typeof options.publicKey.rp.id === "string" ? options.publicKey.rp.id : location.hostname });
        return Promise.reject(refused());
      };
    }
  } catch (e) { /* a page that froze these objects keeps its own behaviour */ }
})();
(() => {
  if (window.top !== window) return;
  // The binding is added through DevTools after the first document starts, so it is looked up at the moment of use.
  const bind = (payload) => { const f = globalThis[__BINDING__]; if (typeof f === "function") f(payload); };
  let last = "";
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
