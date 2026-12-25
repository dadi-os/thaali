use std::fs::OpenOptions;
use std::io::Write;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{Map, Value};

static LOG_LOCK: Mutex<()> = Mutex::new(());

/// The folder Open Logs shows: `thaali.log` (these lines, appended) beside the previous run's `thaali.log.1`. It sits next to the
/// browser profiles' folder, in the machine-local data folder.
pub fn log_dir() -> Option<std::path::PathBuf> {
    dirs::data_local_dir().map(|dir| dir.join("com.dadi.thaali").join("logs"))
}

/// Keeps the last run's log as `thaali.log.1` and starts a fresh `thaali.log`. A folder that cannot be written is reported on stdout and logging to the file stays off.
pub fn start_file() {
    let Some(dir) = log_dir() else { return };
    if let Err(e) = std::fs::create_dir_all(&dir) {
        println!("could not create the log folder {}: {e}", dir.display());
        return;
    }
    let current = dir.join("thaali.log");
    if current.exists() {
        if let Err(e) = std::fs::rename(&current, dir.join("thaali.log.1")) {
            println!("could not rotate {}: {e}", current.display());
        }
    }
    FILE_ON.store(true, std::sync::atomic::Ordering::SeqCst);
}

static FILE_ON: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn rfc3339_now() -> String {
    let duration = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("system clock before unix epoch");
    let total_secs = duration.as_secs();
    let nanos = duration.subsec_nanos();
    let days = total_secs / 86_400;
    let day_secs = total_secs % 86_400;
    let hour = day_secs / 3600;
    let min = (day_secs % 3600) / 60;
    let sec = day_secs % 60;

    let (year, month, day) = civil_from_days(days as i64);
    format!(
        "{year:04}-{month:02}-{day:02}T{hour:02}:{min:02}:{sec:02}.{nanos:09}Z"
    )
}

fn civil_from_days(days: i64) -> (i32, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    (y as i32, m as u32, d as u32)
}

/// Writes a line the app's page logged (`logLine` in the UI) to the log file, so what the UI says reaches `thaali.log` and not only the DevTools console.
#[tauri::command]
pub fn ui_log(level: String, msg: String, code: Option<String>) {
    let level = match level.as_str() {
        "debug" | "info" | "warn" | "error" => level.as_str(),
        _ => "info",
    };
    let msg: String = msg.chars().take(2000).collect();
    emit_with(level, &msg, code.as_deref());
}

/// Carries the engine runtime's own `log` lines (a refused window request, a held popup) into `thaali.log`; no other crate's lines are kept.
struct EngineLog;

impl log::Log for EngineLog {
    fn enabled(&self, metadata: &log::Metadata) -> bool {
        metadata.target().starts_with("tauri_runtime_cef")
    }

    fn log(&self, record: &log::Record) {
        if self.enabled(record.metadata()) {
            let level = match record.level() {
                log::Level::Error => "error",
                log::Level::Warn => "warn",
                _ => "info",
            };
            emit_with(level, &format!("engine: {}", record.args()), Some("engine_log"));
        }
    }

    fn flush(&self) {}
}

/// Starts keeping the engine runtime's log lines; a logger already installed stays.
pub fn capture_engine_logs() {
    if log::set_logger(&EngineLog).is_ok() {
        log::set_max_level(log::LevelFilter::Info);
    }
}

/// Emit a JSON log line aligned with the nas contract
/// (`time` RFC3339, `level`, `service`, `msg`; optional `code`).
pub fn emit(level: &str, msg: impl AsRef<str>) {
    emit_with(level, msg.as_ref(), None);
}

/// Emit a structured log line with an optional stable error `code`.
pub fn emit_with(level: &str, msg: &str, code: Option<&str>) {
    let mut obj = Map::new();
    obj.insert("time".into(), Value::String(rfc3339_now()));
    obj.insert("level".into(), Value::String(level.to_string()));
    obj.insert("service".into(), Value::String("thaali".into()));
    obj.insert("msg".into(), Value::String(msg.to_string()));
    if let Some(code) = code {
        obj.insert("code".into(), Value::String(code.to_string()));
    }
    let line = Value::Object(obj).to_string();

    println!("{line}");

    if FILE_ON.load(std::sync::atomic::Ordering::SeqCst) {
        if let Some(path) = log_dir().map(|dir| dir.join("thaali.log")) {
            let _guard = LOG_LOCK.lock().unwrap_or_else(|e| e.into_inner());
            if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
                let _ = writeln!(file, "{line}");
            }
        }
    }

    if let Ok(path) = std::env::var("THAALI_LOG_FILE") {
        let _guard = LOG_LOCK.lock().expect("thaali log lock");
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .unwrap_or_else(|e| panic!("open THAALI_LOG_FILE {path}: {e}"));
        writeln!(file, "{line}").unwrap_or_else(|e| panic!("write THAALI_LOG_FILE {path}: {e}"));
    }
}

/// The last native view operations, one per line in `native_ops.log` beside `thaali.log`, written as each runs. A crash in the engine leaves nothing in the
/// log (the process is gone), so this file is what the next launch reads to see what ran last. It keeps the last 80 lines.
pub fn breadcrumb(line: &str) {
    let Some(dir) = log_dir() else { return };
    let path = dir.join("native_ops.log");
    let _guard = LOG_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if std::fs::metadata(&path).map(|m| m.len() > 16_384).unwrap_or(false) {
        if let Ok(text) = std::fs::read_to_string(&path) {
            let lines: Vec<&str> = text.lines().collect();
            let kept = lines[lines.len().saturating_sub(80)..].join("\n");
            let _ = std::fs::write(&path, format!("{kept}\n"));
        }
    }
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(file, "{} {line}", rfc3339_now());
        let _ = file.flush();
    }
}
