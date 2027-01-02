// A page of the browser keeps the engine's own `Notification`. The notification plugin puts a stand-in in every web view, the pages of the browser
// included, and there it only fails: it asks an app command a page cannot reach, so `Notification.requestPermission()` rejected on every site. This runs
// before the plugin's script and sets the engine's own aside; the page's own script (`build_page`) puts it back once the plugin has run, before any of
// the page's scripts. The app's own web views keep the stand-in, which is what `shared/desktop/notify.ts` speaks through.
!function () {
  "use strict";
  const internals = window.__TAURI_INTERNALS__;
  const label = internals && internals.metadata && internals.metadata.currentWebview && internals.metadata.currentWebview.label;
  if (typeof label !== "string" || !(label.startsWith("page-") || label.startsWith("spare-")) || typeof window.Notification !== "function") return;
  Object.defineProperty(window, "__dadiNativeNotification", { value: window.Notification, configurable: true });
}();
