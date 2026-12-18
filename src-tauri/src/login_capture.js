(() => {
  if (window.top !== window) return;
  // The binding is added through DevTools after the first document starts, so it is looked up at the moment of use.
  const bind = (payload) => { const f = globalThis[__BINDING__]; if (typeof f === "function") f(payload); };
  let last = "";
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && !el.disabled; };
  const capture = (root) => {
    const scope = root && root.querySelectorAll ? root : document;
    const pws = [...scope.querySelectorAll("input[type=password]")].filter((el) => visible(el) && el.value !== "");
    if (pws.length === 0) return;
    const pw = pws[0];
    // A sign-up form repeats the password; both must agree or it is a change form, which is left alone.
    if (pws.length > 1 && pws.some((el) => el.value !== pw.value)) return;
    const texts = [...scope.querySelectorAll("input")].filter((el) => ["text", "email", "tel", ""].includes((el.type || "").toLowerCase()) && visible(el) && el.value !== "" && (el.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING));
    const user = texts.length ? texts[texts.length - 1].value : "";
    const key = location.hostname + "\n" + user + "\n" + pw.value.length;
    if (key === last) return;
    last = key;
    bind(JSON.stringify({ t: "login", host: location.hostname, username: user, password: pw.value }));
  };
  document.addEventListener("submit", (event) => capture(event.target), true);
  document.addEventListener("click", (event) => {
    const el = event.target instanceof Element ? event.target.closest("button, input[type=submit], [role=button]") : null;
    if (el) capture(el.closest("form") || document);
  }, true);
  document.addEventListener("keydown", (event) => { if (event.key === "Enter" && event.target instanceof HTMLInputElement) capture(event.target.form || document); }, true);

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
