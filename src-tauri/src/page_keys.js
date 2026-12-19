(() => {
  if (window.top !== window) return;
  // The browser-level chords, swallowed here and replayed in the app's own window, where the one shortcut table lives. Everything else reaches the page.
  const chords = __CHORDS__;
  // Held only in this closure: the app accepts a chord only when it carries this, so a page that calls the binding itself cannot press one.
  const nonce = __NONCE__;
  const mac = navigator.platform.startsWith("Mac");
  const bind = (payload) => { const f = globalThis[__BINDING__]; if (typeof f === "function") f(payload); };
  window.addEventListener("keydown", (event) => {
    if (!event.isTrusted || event.isComposing || event.altKey) return;
    const key = event.key.toLowerCase();
    // Ctrl+Tab is Control on every platform; every other chord is Command on a Mac and Control elsewhere, alone.
    const tabbing = key === "tab" && event.ctrlKey && !event.metaKey;
    const modded = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!tabbing && !modded) return;
    const combo = (tabbing ? "ctrl+" : "mod+") + (event.shiftKey ? "shift+" : "") + key;
    if (!chords.includes(combo)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) bind(JSON.stringify({ t: "key", key: combo, n: nonce }));
  }, true);
})();
