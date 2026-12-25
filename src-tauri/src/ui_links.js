// The app's own links that leave the app (`target="_blank"`, or Ctrl/Shift-click) open in the system browser. This is the opener plugin's
// click script, which the plugin would put in every web view, including the pages of the browser: there it cancelled a site's
// `target="_blank"` click and asked an app command that a page cannot reach, so the click opened nothing. It runs here only in the app's
// own web view, and a page's link is the page's own: the engine asks the app, which opens it as a tab (`on_new_window`).
!function () {
  "use strict";
  window.addEventListener("click", (e) => {
    const internals = window.__TAURI_INTERNALS__;
    if (!internals || !internals.metadata || !internals.metadata.currentWebview || internals.metadata.currentWebview.label !== "main") return;
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.altKey) return;
    const a = e.composedPath().find((n) => n instanceof Node && n.nodeName.toUpperCase() === "A");
    if (!a || !a.href || (a.target !== "_blank" && !e.ctrlKey && !e.shiftKey)) return;
    const url = new URL(a.href);
    if (["http:", "https:", "mailto:", "tel:"].every((p) => url.protocol !== p)) return;
    e.preventDefault();
    internals.invoke("plugin:opener|open_url", { url });
  });
}();
