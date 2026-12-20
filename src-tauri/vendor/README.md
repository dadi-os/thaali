# Vendored crates (BRIDGE, to be deleted)

`tauri-runtime-cef` is the published 3.0.0-alpha.8 with six changes. Delete the directory and the
`[patch.crates-io]` block in `../Cargo.toml` when upstream carries all six.

1. `cef` and `cef-dll-sys` are pinned to `=156.7.0` (CEF 156.0.31) instead of `=156.6.1`. The codec CEF build
   (magnetite-cef 156.0.31-25) is newer than 156.0.30 and `cef-dll-sys` rejects a newer archive. Evidence:
   browser-spec-2026-12-16/spike-cef3/RESULTS.md. Remove once upstream pins `cef >= 156.7.0`.
2. `webview.rs`, `EvalScriptWithCallbackDevToolsObserver::on_dev_tools_method_result` dropped its own
   `Registration` while a `MutexGuard` temporary was alive (use-after-free, SIGSEGV after any
   `Webview::eval_with_callback`). The lock is released before the drop. Report upstream.
3. Screen sharing: `cef_impl/client/permission.rs` gains `set_desktop_capture_handler`, `DesktopCaptureRequest`
   and `DesktopCaptureHandler` (re-exported from `lib.rs`; `permission` is `pub(crate)`). Upstream never grants
   `getDisplayMedia` and gives the app no way to answer later. Removing this change also means deleting
   `src-tauri/src/display.rs` (and its `.manage`, `install`, command and permission entry in `lib.rs` and
   `permissions/browser.toml`) and the React path: `displayAsk`/`clearDisplay` in `features/web/local/store.ts`,
   `DisplayPanel.tsx`, the `display` overlay surface and `answerDisplay`.

4. macOS view ordering and liveness (`webview.rs`, `platform/macos/webview.rs`). Showing a child view now moves its
   NSView above its siblings (`addSubview:positioned:relativeTo:`), so an overlay shown after it has measured itself
   is always above the page view, whatever order the two were created or shown in. `set_visible`, `set_bounds`,
   `apply_visible` and `apply_physical_bounds` return when the browser's native view is already gone (they used to
   `expect` it, or message the closing browser's host). Report upstream.

5. macOS layered page (`platform/macos/webview.rs`, `apply_visible`). When a sibling NSView has `tag` 0x44414449 or
   0x44414453 (Thaali's `layering.m`: the layer view that holds the app's webview, and the scrim under it), a shown
   view goes just below the lowest of them instead of above everything. Without such a view nothing changes.

6. A destroyed view is never messaged (`webview.rs`, `runtime.rs`, `platform/macos/webview.rs`). `AppWebview.view_gone` is set when the
   runtime destroys a browser's own native view (`DestroyWebviewHostWindow`); the child stays in `children` until CEF
   acknowledges the close, and its host still returns the freed view's address. `layout_app_window` skips such a child
   and the macOS `try_nsview` returns None. A child whose native handle is already gone (X11 window id 0, no view) is skipped the same way, which the CI smoke's overlay rounds showed Linux needs too. Cause of the Thaali 0.0.371 and 0.0.381 SIGSEGV (a webview created while an
   overlay was closing laid out against the freed view). Report upstream.

## The CEF binary

`scripts/cef-codec.sh` downloads magnetite-cef 156.0.31-25, a third party's build of CEF with the proprietary
codecs, over HTTPS and checks a pinned sha256 per platform before unpacking. It runs inside the app, so a
compromise of that release would be a compromise of the app. A cache hit is trusted, not re-verified. Mirroring the
verified archive in a Dadi-controlled release is the follow-up that removes the third party from the trust path.
