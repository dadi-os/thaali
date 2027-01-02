# Vendored crates (BRIDGE, to be deleted)

`tauri-runtime-cef` is the published 3.0.0-alpha.8 with twelve changes. Delete the directory and the
`[patch.crates-io]` block in `../Cargo.toml` when upstream carries all twelve.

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

7. Blank popups, new-tab navigations and popup navigation (`cef_impl/client/life_span.rs`, `cef_impl/request_handler.rs`,
   `cef_impl/client/mod.rs`, `webview.rs`).
   - A blank, unsized `window.open` the app's new-window handler allows is a `HeldPopup`: created unseen (`WindowInfo.hidden`;
     macOS only, tested there; Windows and Linux create it in view, so a blank window may flash), its first http(s) main-frame
     navigation is asked of the handler as a request of its own, cancelled, and the popup closed. If it gets no address in 2 s it is
     shown (a document written into it), and an address that comes later is still handed to the handler and the window closed.
     The line that turns an empty target address into `about:blank` is an unproven guard: CEF 156 passes `about:blank` already.
   - `RequestHandler::on_open_urlfrom_tab` (a clicked `target=_blank` link, a middle-click, a form with `target=_blank`) puts
     new-tab, background-tab and new-window dispositions to the handler and cancels the engine's own handling; without it CEF
     dropped them silently. The handler cannot be told the disposition, so a background tab is the app's press rule.
   - A popup no longer calls the opener's navigation handler (the app's names the opener's tab, so a sign-in window's addresses were
     reported as the opener's); its main-frame navigations are limited to http, https, about and data.
   - A refused request logs through `log`. Report upstream.

8. Load progress (`webview.rs`, `tauri_ext.rs`, `cef_impl/client/mod.rs`, `cef_impl/client/display.rs`; each place is marked
   `Thaali vendor change 8`). `WebviewBuilderCefExt::on_load_progress` (and the window builder's) registers a
   `LoadProgressHandler`, which the display handler calls from CEF's `OnLoadingProgressChange` with 0.0 to 1.0 for the webview's
   own browser only (never a popup's or a DevTools window's). Upstream surfaces the loading state but not how far the load has
   come, so the address bar's line could only estimate. Used by `src-tauri/src/browser.rs` (`BrowserEvent::Progress`). Removing
   this change means deleting that event, `progress` in `features/web/local/store.ts` and `loaded` in the command stage. Propose upstream.

9. The application's own page menu (`cef_impl/client/context_menu.rs`, `cef_impl/client/mod.rs`, `lib.rs`; each place is marked
   `Thaali vendor change 9`). `set_context_menu_handler(owns, handler)` registers one handler for the webviews whose label `owns`
   accepts. For those, `RunContextMenu` hands the click to it as a `ContextMenuRequest` (pointer, link, image, selection, edit state,
   spelling) and holds CEF's callback, so Chrome's menu is never drawn; the request is answered with an edit in the clicked frame
   (`PageEdit`), an inspection, the clicked picture as pixels, a spelling replacement, a download, or a cancel (also on drop). Each
   answer closes the held menu first and then does the thing on the frame or the host: Chrome runs none of its own commands for a
   menu it never drew, and takes no further right click in the page until the held one is closed. CEF asks only when the page did not take the
   `contextmenu` event, so a page with a menu of its own keeps it. The model is left unfiltered for these webviews, because an emptied
   model is never offered. Only the webview's own browser is taken (never a popup's or a DevTools window's). Upstream can only filter
   Chrome's menu, which cannot be themed. Used by `src-tauri/src/page_menu.rs`. Removing this change means deleting that file (and its
   `.manage`, `install`, command and permission entry), `BrowserEvent::PageMenu` and the React path: `features/web/local/pageMenu.ts`
   and the `pageMenu` state in `features/web/local/store.ts` and `LocalViewer.tsx`. Propose upstream.

10. Chrome's own closers never act on an embedded webview (`cef_impl/client/command.rs`, marked `Thaali vendor change 10`).
   `on_chrome_command` refuses `IDC_CLOSE_TAB` (Ctrl+W, Ctrl+F4), `IDC_CLOSE_WINDOW` (Ctrl+Shift+W, Alt+F4) and `IDC_EXIT`
   (Ctrl+Shift+Q) for the webview's own browser, whatever `allow_chrome_commands` names; a CEF-owned popup and a DevTools window
   keep them. Off macOS these are in every Chrome style browser's accelerator table and run before the page sees the key, and in a
   child view they closed that view's browser: Ctrl+W with the keyboard in Thaali's UI left the window up with the UI gone
   (the release smoke of a91cb962 on Linux). macOS was never affected (its accelerators are the application's menu). Upstream
   blocks the commands that open tabs and windows and not the ones that close them. `scripts/smoke/launch.mjs` presses each of
   them in the UI, an overlay and a page. Report upstream.

11. The page hears Chrome's reserved accelerators first (`cef_impl/client/keyboard.rs`, marked `Thaali vendor change 11`). Off macOS,
   `on_pre_key_event` answers Ctrl+W, Ctrl+T, Ctrl+N, Ctrl+Q (each with or without Shift) and Ctrl+F4 as a keyboard shortcut that
   is not handled, so CEF sends the key to the renderer before the accelerator table. Chromium otherwise runs these before the page
   sees them, and with change 10 refusing the command the key simply vanished: Thaali's Hide Tab (Ctrl+W), Close Tab (Ctrl+Shift+W),
   new tab and reopen tab did nothing on Windows and Linux (the smoke of 04ea146c: the UI heard neither). A key the page leaves
   alone still reaches the accelerator table, where the command handler decides as before. macOS is untouched (its accelerators are
   the application's menu). `scripts/smoke/launch.mjs` fails off macOS when the UI or an overlay does not hear them. Report upstream.
12. A webview says when it takes the keyboard (`cef_impl/client/focus.rs`, its hook in `cef_impl/client/mod.rs` and the export in
   `lib.rs`, marked `Thaali vendor change 12`). `set_focus_handler` registers one callback, and the client's `FocusHandler` calls it
   with the webview's label from `on_got_focus`, for the webview's own browser only (not a popup or DevTools it opened). The crate
   exposes no focus event for a child webview, and Tauri's window focus event is the window's, so the app could not know which of
   several pages on screen holds the keyboard. `browser::watch_focus` keeps the engine's focused page from it (`BrowserEvent::Focus`,
   `browser_placed().focused`, `focusedPage()` in the UI), which is how undo and the chords of a composed tab find their page.
   Without it the focused page is known only from the app's own requests and from a chord pressed in a page. Nothing of CEF's own
   focus behaviour changes: the handler only reports. `scripts/smoke/multiview.mjs` prints what it hears. Report upstream.

## The CEF binary

`scripts/cef-codec.sh` downloads magnetite-cef 156.0.31-25, a third party's build of CEF with the proprietary
codecs, over HTTPS and checks a pinned sha256 per platform before unpacking. It runs inside the app, so a
compromise of that release would be a compromise of the app. A cache hit is trusted, not re-verified. Mirroring the
verified archive in a Dadi-controlled release is the follow-up that removes the third party from the trust path.
