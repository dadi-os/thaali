//! Widevine for protected video. The CDM is Google's and is not part of CEF, so it is copied from
//! the Chrome installed on this machine into the app's own profile layout and handed to CEF by
//! path. Nothing is downloaded and Chrome is only read. When Chrome is missing the page reports
//! no key system, and Settings says why through `widevine_status`.

use std::path::{Path, PathBuf};

use serde::Serialize;

/// Where Chrome keeps its CDM on this platform, newest version first.
fn chrome_cdm_dirs() -> Vec<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        let versions = Path::new("/Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Versions");
        let mut dirs: Vec<PathBuf> = std::fs::read_dir(versions).into_iter().flatten().flatten().map(|e| e.path().join("Libraries/WidevineCdm")).filter(|p| p.join("manifest.json").is_file()).collect();
        dirs.sort();
        dirs.reverse();
        dirs
    }
    #[cfg(target_os = "windows")]
    {
        let root = std::env::var_os("ProgramFiles").map(PathBuf::from).unwrap_or_default().join("Google/Chrome/Application");
        let mut dirs: Vec<PathBuf> = std::fs::read_dir(root).into_iter().flatten().flatten().map(|e| e.path().join("WidevineCdm")).filter(|p| p.join("manifest.json").is_file()).collect();
        dirs.sort();
        dirs.reverse();
        dirs
    }
    #[cfg(target_os = "linux")]
    {
        ["/opt/google/chrome/WidevineCdm", "/opt/google/chrome-beta/WidevineCdm"].iter().map(PathBuf::from).filter(|p| p.join("manifest.json").is_file()).collect()
    }
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            std::fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

fn version_of(dir: &Path) -> Option<String> {
    let text = std::fs::read_to_string(dir.join("manifest.json")).ok()?;
    serde_json::from_str::<serde_json::Value>(&text).ok()?["version"].as_str().map(str::to_string)
}

/// What Settings shows about protected video.
#[derive(Serialize)]
pub struct WidevineStatus {
    pub available: bool,
    pub version: Option<String>,
    pub note: Option<String>,
}

/// Copies the CDM of the installed Chrome under `root/WidevineCdm` when that copy is missing or older, and returns its directory and version.
pub fn install(root: &Path) -> Result<(PathBuf, String), String> {
    let source = chrome_cdm_dirs().into_iter().next().ok_or("Install Google Chrome to play protected video (Netflix, Prime Video and similar); Dadi borrows its Widevine component.")?;
    let version = version_of(&source).ok_or("Chrome's Widevine manifest is unreadable.")?;
    let dest = root.join("WidevineCdm");
    if version_of(&dest).as_deref() != Some(version.as_str()) {
        // Copy beside, then swap in, so a crash half way never leaves a directory whose manifest matches but whose files are missing.
        let staging = root.join("WidevineCdm.new");
        let _ = std::fs::remove_dir_all(&staging);
        copy_dir(&source, &staging).map_err(|e| format!("Couldn't copy Chrome's Widevine component: {e}"))?;
        let _ = std::fs::remove_dir_all(&dest);
        std::fs::rename(&staging, &dest).map_err(|e| format!("Couldn't install Chrome's Widevine component: {e}"))?;
    }
    Ok((dest, version))
}

/// Whether protected video is set up, for Settings.
#[tauri::command]
pub fn widevine_status() -> WidevineStatus {
    let root = crate::cef_root();
    match version_of(&root.join("WidevineCdm")) {
        Some(version) => WidevineStatus { available: true, version: Some(version), note: None },
        None => WidevineStatus { available: false, version: None, note: chrome_cdm_dirs().is_empty().then(|| "Install Google Chrome to play protected video; Dadi borrows its Widevine component.".to_string()) },
    }
}
