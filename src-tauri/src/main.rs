// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

/// Every CEF application is one executable that is also its own renderer, GPU, network and
/// utility process. The attribute runs that helper side for any process Chromium launched with a
/// `--type=` switch and returns before Thaali is built.
#[tauri_runtime_cef::cef_entry_point]
fn main() {
    thaali_lib::run()
}
