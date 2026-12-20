//! The last picture of each tab's page, kept on disk so a cold start can show it on the first frame. A picture is a JPEG data URL in one file named for the tab, under
//! the machine-local data folder; the folder is bounded and the oldest pictures go first. The app decides what may be kept (never a page with a password field).

use std::path::PathBuf;

use tauri::{AppHandle, Manager};

/// The most the folder may hold, in bytes.
const MAX_BYTES: u64 = 24 * 1024 * 1024;

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("snapshots");
    std::fs::create_dir_all(&dir).map_err(|e| format!("snapshots folder: {e}"))?;
    Ok(dir)
}

fn file(app: &AppHandle, tab: &str) -> Result<PathBuf, String> {
    if tab.is_empty() || !tab.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("invalid_request: a tab id is letters, digits and dashes".into());
    }
    Ok(folder(app)?.join(format!("{tab}.txt")))
}

/// Keeps `picture` as `tab`'s, then drops the oldest pictures until the folder fits.
#[tauri::command]
pub async fn snapshot_cache_put(app: AppHandle, tab: String, picture: String) -> Result<(), String> {
    if !picture.starts_with("data:image/") || picture.len() as u64 > MAX_BYTES / 4 {
        return Err("invalid_request: a picture is an image data URL of reasonable size".into());
    }
    std::fs::write(file(&app, &tab)?, picture).map_err(|e| format!("snapshot write: {e}"))?;
    let mut entries: Vec<(std::time::SystemTime, u64, PathBuf)> = std::fs::read_dir(folder(&app)?)
        .map_err(|e| e.to_string())?
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| {
            let meta = entry.metadata().ok()?;
            Some((meta.modified().ok()?, meta.len(), entry.path()))
        })
        .collect();
    entries.sort_by_key(|(modified, _, _)| *modified);
    let mut total: u64 = entries.iter().map(|(_, len, _)| len).sum();
    for (_, len, path) in entries {
        if total <= MAX_BYTES {
            break;
        }
        if std::fs::remove_file(&path).is_ok() {
            total -= len;
        }
    }
    Ok(())
}

/// The kept picture of `tab`, if there is one.
#[tauri::command]
pub async fn snapshot_cache_get(app: AppHandle, tab: String) -> Result<Option<String>, String> {
    match std::fs::read_to_string(file(&app, &tab)?) {
        Ok(picture) => Ok(Some(picture)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("snapshot read: {e}")),
    }
}

/// Forgets the pictures of `tabs` (a deleted tab, a removed workspace, a page that turned out to hold a password field).
#[tauri::command]
pub async fn snapshot_cache_clear(app: AppHandle, tabs: Vec<String>) -> Result<(), String> {
    for tab in tabs {
        match std::fs::remove_file(file(&app, &tab)?) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("snapshot remove: {e}")),
        }
    }
    Ok(())
}
