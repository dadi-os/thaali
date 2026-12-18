(() => {
  if (window.top !== window) return;
  // The browser-level chords, swallowed here and replayed in the app's own window, where the one shortcut table lives. Everything else reaches the page.
  const chords = __CHORDS__;
  const mac = navigator.platform.startsWith("Mac");
  const bind = (payload) => { const f = globalThis[__BINDING__]; if (typeof f === "function") f(payload); };
  window.addEventListener("keydown", (event) => {
    if (!event.isTrusted || event.isComposing || event.shiftKey || event.altKey) return;
    if (mac ? !(event.metaKey && !event.ctrlKey) : !(event.ctrlKey && !event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (!chords.includes(key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) bind(JSON.stringify({ t: "key", key }));
  }, true);
})();
