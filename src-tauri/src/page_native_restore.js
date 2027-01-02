// The other half of `page_native.js`: the engine's own `Notification` goes back where the plugin's stand-in was put.
!function () {
  "use strict";
  const own = window.__dadiNativeNotification;
  if (typeof own !== "function") return;
  delete window.__dadiNativeNotification;
  Object.defineProperty(window, "Notification", { value: own, writable: true, configurable: true, enumerable: false });
}();
