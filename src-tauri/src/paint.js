// Tells the app when the top document has first drawn content (the engine's own first-contentful-paint entry), so its view is put on screen drawn, never blank.
(() => {
  if (window.top !== window) return;
  const bind = (payload) => { const f = globalThis[__BINDING__]; if (typeof f === "function") f(JSON.stringify(payload)); };
  try {
    const observer = new PerformanceObserver((list) => {
      if (list.getEntries().some((entry) => entry.name === "first-contentful-paint")) {
        observer.disconnect();
        bind({ t: "paint" });
      }
    });
    observer.observe({ type: "paint", buffered: true });
  } catch (e) { /* no paint timing here: the finished load stands in */ }
})();
