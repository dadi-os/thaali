// Command-click (Control-click off macOS) on a link opens it in a new tab beside the current one, which the app then shows. The page's own click handlers do not run for it,
// as in a browser. The new tab arrives through the same path as a page's window.open (a popup the app adopts as a tab).
(() => {
  const mac = /Mac/i.test(navigator.platform || "");
  document.addEventListener("click", (event) => {
    if (!event.isTrusted || event.button !== 0 || (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)) return;
    const path = event.composedPath();
    const link = path.find((el) => el instanceof Element && el.tagName === "A" && el.getAttribute("href"));
    if (!link) return;
    const href = link.href;
    if (!/^https?:/i.test(href)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    window.open(href, "_blank");
  }, true);
})();
