# Vendored crates (BRIDGE, to be deleted)

`tauri-runtime-cef` is the published 3.0.0-alpha.8 with exactly one change: `cef` and `cef-dll-sys`
are pinned to `=156.7.0` (CEF 156.0.31) instead of `=156.6.1` (CEF 156.0.30). Reason: the codec CEF
build (magnetite-cef 156.0.31-25) is newer than 156.0.30 and `cef-dll-sys` rejects a newer archive.
Spike evidence: browser-spec-2026-12-16/spike-cef3/RESULTS.md (cef-rs 156.7.0 runs against it).

Removal: once an upstream `tauri-runtime-cef` pins `cef >= 156.7.0`, or the codec build is rebuilt on
156.0.30, delete this directory and the `[patch.crates-io]` block in `../Cargo.toml`.

Second change: `webview.rs`, `EvalScriptWithCallbackDevToolsObserver::on_dev_tools_method_result` dropped
its own `Registration` while a `MutexGuard` temporary was still alive (use-after-free, SIGSEGV in
`pthread_mutex_unlock` after any `Webview::eval_with_callback`). The lock is now released before the
drop. Report upstream; delete this change when a release carries it.
