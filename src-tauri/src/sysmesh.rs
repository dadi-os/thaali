//! Desktop system mesh via Headscale-compatible `tailscaled` (TUN + MagicDNS).
//!
//! Thaali joins the mesh the same way the Nas host does
//! (`tailscale up --login-server …`) so Terminal can reach `os.dadi` and other
//! MagicDNS names.
//!
//! On macOS, `tailscaled` runs as LaunchDaemon `com.dadi.thaali.sysmesh` with
//! KeepAlive so it outlives Thaali quits, osascript teardown, and Wi‑Fi flaps.
//! Leave mesh only runs `tailscale down` — the daemon stays loaded.

use crate::logutil;

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};

const JOIN_TIMEOUT: Duration = Duration::from_secs(45);
const DAEMON_WAIT: Duration = Duration::from_secs(20);

#[cfg(target_os = "macos")]
const MAGIC_DNS_RESOLVER_INSTALL: &str = "/bin/mkdir -p /etc/resolver && /usr/bin/printf 'nameserver 100.100.100.100\\n' > /etc/resolver/dadi && /usr/bin/dscacheutil -flushcache; /usr/bin/killall -HUP mDNSResponder 2>/dev/null; true";

#[cfg(target_os = "macos")]
const SYSMESH_LAUNCHD_LABEL: &str = "com.dadi.thaali.sysmesh";

#[cfg(target_os = "macos")]
const SYSMESH_LAUNCHD_PLIST: &str = "/Library/LaunchDaemons/com.dadi.thaali.sysmesh.plist";

/// LaunchDaemon label from before the desktop app was renamed Thaali. Install
/// boots it out and deletes its plist so two `tailscaled` never share the TUN.
#[cfg(target_os = "macos")]
const RETIRED_LAUNCHD_LABEL: &str = "com.dadi.hath.sysmesh";

/// Plist path of [`RETIRED_LAUNCHD_LABEL`].
#[cfg(target_os = "macos")]
const RETIRED_LAUNCHD_PLIST: &str = "/Library/LaunchDaemons/com.dadi.hath.sysmesh.plist";

struct Bins {
    tailscale: PathBuf,
    tailscaled: PathBuf,
}

/// Bring up system Tailscale against Headscale. Returns the local MagicDNS HTTP proxy port.
///
/// `refresh` is for a path that went stale while `tailscaled` still says Running (for example after
/// the box rebooted): the node is taken down first, so the join below runs again on its saved login
/// instead of being skipped. `tailscale down` and `up` go through the daemon's socket and need no
/// administrator password.
pub fn start(
    app: &AppHandle,
    control_url: &str,
    auth_key: &str,
    hostname: &str,
    refresh: bool,
) -> Result<u16, String> {
    let state_dir = sysmesh_dir(app)?;
    let socket = local_api_path(&state_dir);
    let bins = resolve_bins(app)?;

    logutil::emit("info", format!("sysmesh start hostname={hostname} login-server={control_url}"));
    ensure_daemon(&bins, &state_dir, &socket)?;
    if refresh && backend_running(&bins, &socket) {
        logutil::emit("info", "sysmesh refresh: taking the node down to re-establish its path");
        tailscale_down(&bins, &socket);
        thread::sleep(Duration::from_millis(500));
    }
    if backend_running(&bins, &socket) {
        logutil::emit("info", "sysmesh already Running; skipping tailscale up");
        #[cfg(windows)]
        ensure_unattended(&bins, &socket)?;
    } else if key_spent(&state_dir, auth_key) {
        logutil::emit("info", "sysmesh setup code already used; resuming the saved login");
        tailscale_up(&bins, &socket, control_url, None, hostname)
            .map_err(|e| format!("{e}. If dadi no longer knows this device, make a new setup code with dadi devices add on the box."))?;
        wait_until_running(&bins, &socket)?;
    } else {
        tailscale_up(&bins, &socket, control_url, Some(auth_key), hostname)?;
        wait_until_running(&bins, &socket)?;
    }
    mark_key_spent(&state_dir, auth_key)?;
    let port = crate::meshproxy::start()?;
    ensure_magic_dns_resolver()?;
    ensure_mesh_ca(app)?;

    logutil::emit(
        "info",
        format!("sysmesh up hostname={hostname} login-server={control_url} proxy=127.0.0.1:{port}"),
    );
    Ok(port)
}

/// Leave the mesh (`tailscale down`) and stop the local HTTP proxy.
///
/// Keeps `tailscaled` (LaunchDaemon on macOS) and `/etc/resolver/dadi` so the
/// next join does not re-prompt for administrator privileges.
pub fn stop(app: &AppHandle) -> Result<(), String> {
    let state_dir = sysmesh_dir(app)?;
    let socket = local_api_path(&state_dir);
    if let Ok(bins) = resolve_bins(app) {
        tailscale_down(&bins, &socket);
    }
    crate::meshproxy::stop();
    logutil::emit("info", "sysmesh down (daemon kept for rejoin)");
    Ok(())
}

/// `tailscale down` through thaali's own socket; its failure is ignored (a node already down has nothing to take down).
fn tailscale_down(bins: &Bins, socket: &Path) {
    let mut args = socket_cli_args(socket);
    args.push("down".into());
    let mut cmd = Command::new(&bins.tailscale);
    hide_console(&mut cmd);
    let _ = cmd.args(&args).stdout(Stdio::null()).stderr(Stdio::null()).status();
}

/// Forget this device's dadi identity so it is ready for a fresh setup code:
/// `tailscale down` through thaali's own socket, then the local proxy stops.
///
/// Never runs `tailscale logout`, which asks the control server and fails for a node it
/// has already deleted; the next join's `up --force-reauth --reset` replaces the identity.
/// A daemon that does not answer has nothing up to take down; a `down` that fails is an error.
pub fn forget(app: &AppHandle) -> Result<(), String> {
    let state_dir = sysmesh_dir(app)?;
    let socket = local_api_path(&state_dir);
    let bins = resolve_bins(app)?;
    if socket_live(&socket) || daemon_reports_via_cli(&bins, &socket) {
        let mut args = socket_cli_args(&socket);
        args.push("down".into());
        let mut cmd = Command::new(&bins.tailscale);
        hide_console(&mut cmd);
        let output = cmd
            .args(&args)
            .output()
            .map_err(|e| format!("tailscale down: {e}"))?;
        if !output.status.success() {
            return Err(format!(
                "tailscale down failed: {} {}",
                String::from_utf8_lossy(&output.stderr).trim(),
                String::from_utf8_lossy(&output.stdout).trim()
            ));
        }
    } else {
        logutil::emit("info", "sysmesh forget: tailscaled not answering, nothing to take down");
    }
    crate::meshproxy::stop();
    logutil::emit("info", "sysmesh forgotten: down and proxy stopped");
    Ok(())
}

/// `2` connected / `0` disconnected (matches mesh_status shape).
pub fn status(app: &AppHandle) -> u8 {
    let Ok(state_dir) = sysmesh_dir(app) else {
        return 0;
    };
    let socket = local_api_path(&state_dir);
    let Ok(bins) = resolve_bins(app) else {
        return 0;
    };
    if backend_running(&bins, &socket) {
        2
    } else {
        0
    }
}

#[cfg(unix)]
fn state_owned_by_root(state_dir: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    state_dir
        .join("tailscaled.state")
        .metadata()
        .map(|m| m.uid() == 0)
        .unwrap_or(false)
}

#[cfg(not(unix))]
fn state_owned_by_root(_state_dir: &Path) -> bool {
    false
}

fn sysmesh_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir: {e}"))?;
    let dir = data.join("sysmesh");
    fs::create_dir_all(&dir).map_err(|e| format!("create sysmesh dir: {e}"))?;
    Ok(dir)
}

/// LocalAPI endpoint: Unix socket on Unix; named pipe on Windows.
fn local_api_path(state_dir: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        let _ = state_dir;
        PathBuf::from(r"\\.\pipe\dadi-sysmesh")
    }
    #[cfg(not(windows))]
    {
        state_dir.join("tailscaled.sock")
    }
}

fn platform_bin_dir() -> &'static str {
    if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        "darwin-arm64"
    } else if cfg!(all(target_os = "macos", target_arch = "x86_64")) {
        "darwin-amd64"
    } else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        "linux-amd64"
    } else if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
        "windows-amd64"
    } else {
        "unsupported"
    }
}

fn resolve_bins(app: &AppHandle) -> Result<Bins, String> {
    let names = if cfg!(windows) {
        ("tailscale.exe", "tailscaled.exe")
    } else {
        ("tailscale", "tailscaled")
    };
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(res) = app.path().resource_dir() {
        candidates.push(res.join("bin").join(platform_bin_dir()));
        candidates.push(res.join(platform_bin_dir()));
        candidates.push(res.clone());
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("bin").join(platform_bin_dir()));
            candidates.push(dir.join(platform_bin_dir()));
            candidates.push(dir.to_path_buf());
        }
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("bin")
            .join(platform_bin_dir()),
    );

    for dir in &candidates {
        let tailscale = dir.join(names.0);
        let tailscaled = dir.join(names.1);
        if !(tailscale.is_file() && tailscaled.is_file()) {
            continue;
        }
        #[cfg(windows)]
        {
            let wintun = dir.join("wintun.dll");
            if !wintun.is_file() {
                return Err(format!(
                    "wintun.dll missing next to {} — run `cd net && ./build-tailscale.sh windows-amd64`",
                    dir.display()
                ));
            }
        }
        return Ok(Bins {
            tailscale,
            tailscaled,
        });
    }

    Err(format!(
        "tailscale/tailscaled binaries not found (looked under resource/bin/{0}). Run `cd net && ./build-tailscale.sh {0}`.",
        platform_bin_dir()
    ))
}

fn socket_cli_args(socket: &Path) -> Vec<String> {
    vec!["--socket".into(), socket.to_string_lossy().into_owned()]
}

/// True when the LocalAPI socket accepts a connection. Always false on Windows,
/// where named pipe readiness is probed via `tailscale status` in `ensure_daemon`.
fn socket_live(socket: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::net::UnixStream;
        match UnixStream::connect(socket) {
            Ok(mut s) => {
                let _ = s.write_all(&[]);
                true
            }
            Err(_) => false,
        }
    }
    #[cfg(windows)]
    {
        let _ = socket;
        false
    }
}

/// Starts `tailscaled` unless it already answers, via its socket or, on Windows,
/// via LocalAPI status JSON. On macOS, while the retired LaunchDaemon is still
/// installed, the install runs first so the retired daemon is replaced even when it answers.
fn ensure_daemon(bins: &Bins, state_dir: &Path, socket: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    if Path::new(RETIRED_LAUNCHD_PLIST).is_file() {
        logutil::emit("info", "sysmesh replacing retired LaunchDaemon com.dadi.hath.sysmesh");
        return install_macos_launchd_daemon(bins, state_dir, socket, &state_dir.join("tailscaled.log"));
    }
    if socket_live(socket) || daemon_reports_via_cli(bins, socket) {
        return Ok(());
    }
    start_daemon(bins, state_dir, socket)?;
    let deadline = Instant::now() + DAEMON_WAIT;
    while Instant::now() < deadline {
        if socket_live(socket) || daemon_reports_via_cli(bins, socket) {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(200));
    }
    Err(format!(
        "tailscaled did not open socket at {} within {}s — check sysmesh/tailscaled.log (macOS may prompt for admin to create the TUN).",
        socket.display(),
        DAEMON_WAIT.as_secs()
    ))
}

/// True when LocalAPI is reachable. `tailscale status` exits 1 while Logged out /
/// NeedsLogin, so readiness must not require a successful exit — only status JSON.
fn daemon_reports_via_cli(bins: &Bins, socket: &Path) -> bool {
    let mut args = socket_cli_args(socket);
    args.extend(["status".into(), "--json".into()]);
    let mut cmd = Command::new(&bins.tailscale);
    hide_console(&mut cmd);
    let Ok(output) = cmd.args(&args).output() else {
        return false;
    };
    local_api_status_json_ok(&output.stdout)
}

/// True when `tailscale status --json` stdout shows any BackendState (daemon up).
fn local_api_status_json_ok(stdout: &[u8]) -> bool {
    String::from_utf8_lossy(stdout).contains("\"BackendState\"")
}

/// Suppress console flashes for short-lived CLI probes on Windows.
fn hide_console(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    {
        let _ = cmd;
    }
}

fn start_daemon(bins: &Bins, state_dir: &Path, socket: &Path) -> Result<(), String> {
    let log_path = state_dir.join("tailscaled.log");

    #[cfg(target_os = "macos")]
    {
        return start_daemon_macos(bins, state_dir, socket, &log_path);
    }

    #[cfg(target_os = "linux")]
    {
        return start_daemon_linux(bins, state_dir, socket, &log_path);
    }

    #[cfg(windows)]
    {
        return start_daemon_windows(bins, state_dir, socket, &log_path);
    }

    #[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
    {
        spawn_daemon_process(bins, state_dir, socket, &log_path)
    }
}

fn spawn_daemon_process(
    bins: &Bins,
    state_dir: &Path,
    socket: &Path,
    log_path: &Path,
) -> Result<(), String> {
    let log = fs::File::create(log_path).map_err(|e| format!("tailscaled log: {e}"))?;
    let log_err = log
        .try_clone()
        .map_err(|e| format!("tailscaled log: {e}"))?;
    let child = Command::new(&bins.tailscaled)
        .arg("--statedir")
        .arg(state_dir)
        .arg("--socket")
        .arg(socket)
        .stdin(Stdio::null())
        .stdout(log)
        .stderr(log_err)
        .spawn()
        .map_err(|e| {
            format!("failed to start tailscaled (TUN usually needs admin / CAP_NET_ADMIN): {e}")
        })?;
    std::mem::forget(child);
    Ok(())
}

/// Starts `tailscaled` under LaunchDaemon KeepAlive (survives Thaali + shell exit).
#[cfg(target_os = "macos")]
fn start_daemon_macos(
    bins: &Bins,
    state_dir: &Path,
    socket: &Path,
    log_path: &Path,
) -> Result<(), String> {
    if try_reuse_running_daemon(state_dir, socket) {
        logutil::emit("info", "sysmesh reusing existing tailscaled");
        return Ok(());
    }
    if try_launchd_revive(socket) {
        logutil::emit("info", "sysmesh revived via launchd KeepAlive");
        return Ok(());
    }

    if !state_owned_by_root(state_dir) {
        if spawn_daemon_process(bins, state_dir, socket, log_path).is_ok() {
            let deadline = Instant::now() + Duration::from_secs(3);
            while Instant::now() < deadline {
                if socket_live(socket) {
                    return Ok(());
                }
                thread::sleep(Duration::from_millis(100));
            }
        }
    }

    install_macos_launchd_daemon(bins, state_dir, socket, log_path)
}

/// Wait for an already-installed LaunchDaemon to bring the socket back (no password).
/// KeepAlive restarts a crashed job on its own, so it gets a few seconds before a kickstart.
#[cfg(target_os = "macos")]
fn try_launchd_revive(socket: &Path) -> bool {
    if !Path::new(SYSMESH_LAUNCHD_PLIST).is_file() {
        return false;
    }
    if wait_socket_live(socket, Duration::from_secs(6)) {
        return true;
    }
    let domain = format!("system/{SYSMESH_LAUNCHD_LABEL}");
    let _ = Command::new("launchctl")
        .args(["kickstart", "-k", &domain])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
    wait_socket_live(socket, Duration::from_secs(8))
}

/// One-time (or repair) admin install: stable binary + LaunchDaemon + resolver.
/// launchd owns the daemon, not osascript, so quitting Thaali cannot SIGTERM it.
#[cfg(target_os = "macos")]
fn install_macos_launchd_daemon(
    bins: &Bins,
    state_dir: &Path,
    socket: &Path,
    log_path: &Path,
) -> Result<(), String> {
    let daemon_bin = state_dir.join("bin").join("tailscaled");
    let staged = stage_sysmesh_launchd_plist(&daemon_bin, state_dir, socket, log_path)?;
    let resolver_bit = if macos_magic_dns_resolver_ok() {
        "true"
    } else {
        MAGIC_DNS_RESOLVER_INSTALL
    };

    logutil::emit(
        "info",
        "sysmesh requesting admin to install LaunchDaemon com.dadi.thaali.sysmesh",
    );

    let script = format!(
        "{rotate}; /bin/mkdir -p {bindir} && \
/bin/cp -f {src} {daemon} && /bin/chmod 755 {daemon} && \
/bin/cp -f {staged} {plist} && /bin/chmod 644 {plist} && \
/bin/launchctl bootout system/{retired} 2>/dev/null; /bin/rm -f {retired_plist}; \
/bin/launchctl bootout system/{label} 2>/dev/null; \
/bin/launchctl bootstrap system {plist} && \
/bin/launchctl enable system/{label} && \
/bin/launchctl kickstart -k system/{label}; \
/bin/sleep 1; /bin/chmod 666 {socket} 2>/dev/null; {resolver}; true",
        rotate = rotate_log_step(log_path),
        bindir = sh_single_quote(&state_dir.join("bin").to_string_lossy()),
        src = sh_single_quote(&bins.tailscaled.to_string_lossy()),
        daemon = sh_single_quote(&daemon_bin.to_string_lossy()),
        staged = sh_single_quote(&staged.to_string_lossy()),
        plist = sh_single_quote(SYSMESH_LAUNCHD_PLIST),
        label = SYSMESH_LAUNCHD_LABEL,
        retired = RETIRED_LAUNCHD_LABEL,
        retired_plist = sh_single_quote(RETIRED_LAUNCHD_PLIST),
        socket = sh_single_quote(&socket.to_string_lossy()),
        resolver = resolver_bit,
    );

    let apple = format!(
        "do shell script \"{}\" with administrator privileges",
        apple_escape(&script)
    );

    let mut child = Command::new("osascript")
        .arg("-e")
        .arg(&apple)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("osascript (admin LaunchDaemon): {e}"))?;

    let deadline = Instant::now() + Duration::from_secs(90);
    loop {
        if socket.exists() {
            let _ = Command::new("/bin/chmod")
                .args(["666", &socket.to_string_lossy()])
                .status();
            if socket_live(socket) {
                let _ = child.try_wait();
                return Ok(());
            }
        }
        match child.try_wait() {
            Ok(Some(status)) if !status.success() => {
                let err = match child.stderr.take() {
                    Some(mut s) => {
                        let mut buf = String::new();
                        let _ = std::io::Read::read_to_string(&mut s, &mut buf);
                        buf
                    }
                    None => String::new(),
                };
                return Err(format!(
                    "admin approval required to install the dadi network daemon: {err}"
                ));
            }
            Ok(Some(_)) => {
                if wait_socket_live(socket, Duration::from_secs(5)) {
                    return Ok(());
                }
                let log = fs::read_to_string(log_path)
                    .map_err(|e| format!("LaunchDaemon installed but tailscaled socket never came up; read {}: {e}", log_path.display()))?;
                return Err(format!(
                    "LaunchDaemon installed but tailscaled socket never came up — {}",
                    log.trim()
                ));
            }
            Ok(None) => {}
            Err(e) => return Err(format!("osascript (admin LaunchDaemon): {e}")),
        }
        if Instant::now() >= deadline {
            return Err(
                "admin approval timed out. Approve the password prompt, then join again.".into(),
            );
        }
        thread::sleep(Duration::from_millis(200));
    }
}

/// Stage a KeepAlive LaunchDaemon plist in a user-writable temp path.
#[cfg(target_os = "macos")]
fn stage_sysmesh_launchd_plist(
    daemon_bin: &Path,
    state_dir: &Path,
    socket: &Path,
    log_path: &Path,
) -> Result<PathBuf, String> {
    let staged = std::env::temp_dir().join("com.dadi.thaali.sysmesh.plist");
    let xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>{label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>{daemon}</string>
    <string>--statedir={statedir}</string>
    <string>--socket={socket}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>{log}</string>
  <key>StandardErrorPath</key>
  <string>{log}</string>
  <key>ThrottleInterval</key>
  <integer>2</integer>
</dict>
</plist>
"#,
        label = SYSMESH_LAUNCHD_LABEL,
        daemon = xml_escape(&daemon_bin.to_string_lossy()),
        statedir = xml_escape(&state_dir.to_string_lossy()),
        socket = xml_escape(&socket.to_string_lossy()),
        log = xml_escape(&log_path.to_string_lossy()),
    );
    fs::write(&staged, xml).map_err(|e| format!("stage LaunchDaemon plist: {e}"))?;
    Ok(staged)
}

#[cfg(target_os = "macos")]
fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

#[cfg(target_os = "macos")]
fn wait_socket_live(socket: &Path, budget: Duration) -> bool {
    let deadline = Instant::now() + budget;
    while Instant::now() < deadline {
        if socket.exists() {
            let _ = Command::new("/bin/chmod")
                .args(["666", &socket.to_string_lossy()])
                .status();
        }
        if socket_live(socket) {
            return true;
        }
        thread::sleep(Duration::from_millis(150));
    }
    false
}

#[cfg(target_os = "linux")]
fn start_daemon_linux(
    bins: &Bins,
    state_dir: &Path,
    socket: &Path,
    log_path: &Path,
) -> Result<(), String> {
    if spawn_daemon_process(bins, state_dir, socket, log_path).is_ok() {
        let deadline = Instant::now() + Duration::from_secs(3);
        while Instant::now() < deadline {
            if socket_live(socket) {
                return Ok(());
            }
            thread::sleep(Duration::from_millis(100));
        }
    }

    let script = format!(
        "{rotate}; mkdir -p {statedir} && rm -f {socket} && nohup {tailscaled} --statedir={statedir} --socket={socket} >{log} 2>&1 </dev/null & echo $! >{pidfile}; sleep 1; chmod 666 {socket} 2>/dev/null; true",
        rotate = rotate_log_step(log_path),
        statedir = sh_single_quote(&state_dir.to_string_lossy()),
        socket = sh_single_quote(&socket.to_string_lossy()),
        tailscaled = sh_single_quote(&bins.tailscaled.to_string_lossy()),
        log = sh_single_quote(&log_path.to_string_lossy()),
        pidfile = sh_single_quote(&state_dir.join("tailscaled.pid").to_string_lossy()),
    );

    let elevators = [
        ("pkexec", vec!["/bin/sh".into(), "-c".into(), script.clone()]),
        ("sudo", vec!["-n".into(), "/bin/sh".into(), "-c".into(), script.clone()]),
    ];
    let mut last_err = String::from("no pkexec/sudo available");
    for (bin, args) in elevators {
        let output = Command::new(bin).args(&args).output();
        match output {
            Ok(o) if o.status.success() => {
                let deadline = Instant::now() + DAEMON_WAIT;
                while Instant::now() < deadline {
                    if socket_live(socket) {
                        return Ok(());
                    }
                    thread::sleep(Duration::from_millis(200));
                }
                return Ok(());
            }
            Ok(o) => {
                last_err = format!(
                    "{bin}: {}",
                    String::from_utf8_lossy(&o.stderr).trim()
                );
            }
            Err(e) => last_err = format!("{bin}: {e}"),
        }
    }
    Err(format!(
        "admin / CAP_NET_ADMIN required to create the dadi network interface ({last_err})"
    ))
}

/// Strip Windows `\\?\` / `\\?\UNC\` prefixes so `cmd` and PowerShell accept the path.
#[cfg(windows)]
fn win_shell_path(path: &Path) -> String {
    let s = path.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        s.into_owned()
    }
}

/// Starts elevated `tailscaled` on Windows (Wintun + named-pipe SDDL need admin).
///
/// Unelevated listen always fails with ERROR_INVALID_OWNER (`O:BA` pipe SDDL).
/// Elevates the exe via `RunAs` with WorkingDirectory set so `wintun.dll` loads;
/// paths are stripped of Rust's `\\?\` prefix (`cmd` cannot open those).
/// Like the macOS LaunchDaemon, it runs a copy under `sysmesh\bin` so the
/// unelevated app updater never has to replace an exe an elevated process holds.
#[cfg(windows)]
fn start_daemon_windows(
    bins: &Bins,
    state_dir: &Path,
    socket: &Path,
    log_path: &Path,
) -> Result<(), String> {
    let bin_dir = bins.tailscaled.parent().ok_or_else(|| {
        format!(
            "tailscaled path has no parent directory: {}",
            bins.tailscaled.display()
        )
    })?;
    let daemon_dir = state_dir.join("bin");
    fs::create_dir_all(&daemon_dir)
        .map_err(|e| format!("create {}: {e}", daemon_dir.display()))?;
    for name in ["tailscaled.exe", "wintun.dll"] {
        let dest = daemon_dir.join(name);
        fs::copy(bin_dir.join(name), &dest)
            .map_err(|e| format!("copy {name} to {}: {e}", dest.display()))?;
    }
    let exe = win_shell_path(&daemon_dir.join("tailscaled.exe"));
    let workdir = win_shell_path(&daemon_dir);
    let statedir = win_shell_path(state_dir);
    let sock = win_shell_path(socket);

    fs::write(
        log_path,
        format!(
            "elevating tailscaled exe={exe} workdir={workdir}\r\n\
             (elevated stdout is not captured under UAC RunAs; Tailscale also logs under %LocalAppData%\\Tailscale)\r\n"
        ),
    )
    .map_err(|e| format!("write tailscaled elevate log: {e}"))?;

    let elevate = format!(
        "Start-Process -FilePath {} -WorkingDirectory {} -ArgumentList {},{} -Verb RunAs -WindowStyle Hidden",
        ps_quote(&exe),
        ps_quote(&workdir),
        ps_quote(&format!("--statedir={statedir}")),
        ps_quote(&format!("--socket={sock}")),
    );
    let mut ps = Command::new("powershell");
    hide_console(&mut ps);
    let output = ps
        .args(["-NoProfile", "-Command", &elevate])
        .output()
        .map_err(|e| format!("elevated tailscaled (UAC): {e}"))?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "admin approval required to create the dadi network interface (Wintun): {err}"
        ));
    }

    let deadline = Instant::now() + DAEMON_WAIT;
    while Instant::now() < deadline {
        if daemon_reports_via_cli(bins, socket) {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(250));
    }
    Err(windows_daemon_ready_timeout(log_path))
}

/// Builds the Windows daemon-ready timeout error.
///
/// Elevated stdout is not redirected under UAC `RunAs`, so this points at the
/// elevate header we wrote plus Tailscale's own LocalAppData logs.
#[cfg(windows)]
fn windows_daemon_ready_timeout(log_path: &Path) -> String {
    format!(
        "elevated tailscaled did not become ready within {}s — approve UAC if prompted; see {} and %LocalAppData%\\Tailscale (leftover C:\\ProgramData\\Tailscale can also block Wintun)",
        DAEMON_WAIT.as_secs(),
        log_path.display()
    )
}

/// Records the setup code that is now joined (`joined-key` in the sysmesh state
/// dir), so a later start resumes the saved login instead of presenting it again.
fn mark_key_spent(state_dir: &Path, auth_key: &str) -> Result<(), String> {
    let path = state_dir.join("joined-key");
    fs::write(&path, auth_key).map_err(|e| format!("write {}: {e}", path.display()))
}

/// True when `auth_key` already joined this device. Nas setup codes are single-use
/// and expire after an hour, so presenting one again with `--force-reauth` throws
/// away a node login Headscale still accepts ("authkey expired").
fn key_spent(state_dir: &Path, auth_key: &str) -> bool {
    fs::read_to_string(state_dir.join("joined-key"))
        .map(|joined| joined == auth_key)
        .unwrap_or(false)
}

/// Joins the mesh with `tailscale up`. With a fresh setup code, `--force-reauth`
/// lets it log in even while the daemon still runs an earlier identity, which `up`
/// otherwise refuses when the code's control URL differs ("can't change
/// --login-server without --force-reauth"). Without one, `up` resumes the saved
/// login (after a reboot, a daemon restart or `tailscale down`). `--timeout` bounds
/// the CLI's own wait for Running so a stalled `up` returns an error instead of
/// hanging the app. On Windows, tailscaled ties the session to the CLI client that
/// started it and resets to NoState when that client exits, so `--unattended`
/// (ForceDaemon) keeps the node up after `up` returns.
fn tailscale_up(
    bins: &Bins,
    socket: &Path,
    control_url: &str,
    auth_key: Option<&str>,
    hostname: &str,
) -> Result<(), String> {
    let login = control_url.trim_end_matches('/');
    let mut args = socket_cli_args(socket);
    args.extend([
        "up".into(),
        format!("--login-server={login}"),
        format!("--hostname={hostname}"),
        "--accept-dns=true".into(),
        "--reset".into(),
        format!("--timeout={}s", JOIN_TIMEOUT.as_secs()),
    ]);
    if let Some(key) = auth_key {
        args.extend([format!("--authkey={key}"), "--force-reauth".into()]);
    }
    #[cfg(windows)]
    args.push("--unattended".into());
    let mut cmd = Command::new(&bins.tailscale);
    hide_console(&mut cmd);
    let output = cmd
        .args(&args)
        .output()
        .map_err(|e| format!("tailscale up: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        return Err(format!(
            "tailscale up failed: {} {}",
            stderr.trim(),
            stdout.trim()
        ));
    }
    Ok(())
}

/// Re-applies unattended mode on a node that is already Running. Nodes joined by
/// builds without --unattended (or reset by a later `up --reset`) otherwise drop to
/// NoState once the daemon restarts, e.g. after an app update.
#[cfg(windows)]
fn ensure_unattended(bins: &Bins, socket: &Path) -> Result<(), String> {
    let mut args = socket_cli_args(socket);
    args.extend(["set".into(), "--unattended=true".into()]);
    let mut cmd = Command::new(&bins.tailscale);
    hide_console(&mut cmd);
    let output = cmd
        .args(&args)
        .output()
        .map_err(|e| format!("tailscale set --unattended: {e}"))?;
    if !output.status.success() {
        return Err(format!(
            "tailscale set --unattended failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok(())
}

fn wait_until_running(bins: &Bins, socket: &Path) -> Result<(), String> {
    let deadline = Instant::now() + JOIN_TIMEOUT;
    while Instant::now() < deadline {
        match backend_state(bins, socket) {
            Backend::Running => return Ok(()),
            Backend::LoggedOut(reason) => {
                return Err(format!(
                    "dadi did not accept this setup code ({reason}). Make a new one with dadi devices add on the box."
                ))
            }
            Backend::Down => thread::sleep(Duration::from_millis(400)),
        }
    }
    Err("Connecting to dadi timed out. Check the setup code or network.".into())
}

/// The join state read from `tailscale status --json`.
#[derive(Debug, PartialEq)]
enum Backend {
    Running,
    /// BackendState is Running only on a cached netmap while control refuses the login;
    /// holds tailscaled's login-state health message.
    LoggedOut(String),
    Down,
}

fn backend_running(bins: &Bins, socket: &Path) -> bool {
    backend_state(bins, socket) == Backend::Running
}

/// Reads `tailscale status --json`. The exit code is ignored: it is often non-zero
/// before the backend is running.
fn backend_state(bins: &Bins, socket: &Path) -> Backend {
    let mut args = socket_cli_args(socket);
    args.extend(["status".into(), "--json".into()]);
    let mut cmd = Command::new(&bins.tailscale);
    hide_console(&mut cmd);
    let Ok(output) = cmd.args(&args).output() else {
        return Backend::Down;
    };
    parse_backend(&output.stdout)
}

/// Classifies status JSON. tailscaled keeps reporting Running from the previous
/// identity's cached netmap after a login is refused (for example "authkey already
/// used"), so a login-state health warning overrides BackendState.
fn parse_backend(stdout: &[u8]) -> Backend {
    let Ok(status) = serde_json::from_slice::<serde_json::Value>(stdout) else {
        return Backend::Down;
    };
    if status["BackendState"] != "Running" {
        return Backend::Down;
    }
    let logged_out = status["Health"].as_array().and_then(|health| {
        health
            .iter()
            .filter_map(|h| h.as_str())
            .find(|h| h.starts_with("You are logged out"))
    });
    match logged_out {
        Some(message) => Backend::LoggedOut(message.to_string()),
        None => Backend::Running,
    }
}

fn ensure_magic_dns_resolver() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        if macos_magic_dns_resolver_ok() {
            return Ok(());
        }
        logutil::emit("info", "sysmesh installing /etc/resolver/dadi for os.dadi");
        run_osascript_admin(MAGIC_DNS_RESOLVER_INSTALL)?;
        if !macos_magic_dns_resolver_ok() {
            return Err(
                "admin approval required to resolve os.dadi (install /etc/resolver/dadi)".into(),
            );
        }
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        Ok(())
    }
}

/// Trust the mesh CA so Bitwarden can use https://chaavi.dadi.
///
/// Prefers `ca_pem` from saved credentials; otherwise fetches `GET /ca` from nas.dadi.
/// A failed or cancelled install is logged and does not fail the join, since the
/// recover loop would otherwise re-prompt forever.
fn ensure_mesh_ca(app: &AppHandle) -> Result<(), String> {
    let pem = match load_ca_pem(app)? {
        Some(p) => p,
        None => match fetch_ca_pem_from_nas() {
            Ok(p) => p,
            Err(e) => {
                logutil::emit("warn", format!("sysmesh mesh CA unavailable: {e}"));
                return Ok(());
            }
        },
    };
    let ca_path = sysmesh_dir(app)?.join("mesh-ca.crt");
    fs::write(&ca_path, pem.as_bytes()).map_err(|e| format!("write mesh CA: {e}"))?;
    if let Err(e) = install_mesh_ca(&ca_path) {
        logutil::emit("warn", format!("sysmesh mesh CA install deferred: {e}"));
    }
    Ok(())
}

/// The mesh CA PEM saved with this device's credentials, if any.
fn load_ca_pem(app: &AppHandle) -> Result<Option<String>, String> {
    Ok(crate::net::mesh_load_credentials(app.clone())?
        .and_then(|creds| creds.ca_pem)
        .filter(|p| p.contains("BEGIN CERTIFICATE")))
}

/// Fetches the mesh CA from `http://nas.dadi/ca`; needs the MagicDNS resolver installed.
fn fetch_ca_pem_from_nas() -> Result<String, String> {
    let output = Command::new("curl")
        .args(["-fsS", "-m", "5", "http://nas.dadi/ca"])
        .output()
        .map_err(|e| format!("curl mesh CA: {e}"))?;
    if !output.status.success() {
        return Err(format!(
            "GET /ca failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    let body = String::from_utf8(output.stdout).map_err(|e| format!("CA utf8: {e}"))?;
    if !body.contains("BEGIN CERTIFICATE") {
        return Err("GET /ca did not return a PEM certificate".into());
    }
    Ok(body)
}

/// Trusts the mesh CA system-wide and stamps the PEM beside it, since the Keychain
/// lookup can lag and recover or rejoin must not prompt again.
fn install_mesh_ca(ca_path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        if mesh_ca_install_recorded(ca_path) {
            return Ok(());
        }
        if macos_mesh_ca_trusted(ca_path) {
            return record_mesh_ca_install(ca_path);
        }
        logutil::emit("info", "sysmesh installing mesh CA for https://chaavi.dadi");
        let path = ca_path.to_string_lossy().replace('\'', "'\\''");
        let script = format!(
            "/usr/bin/security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain '{path}'"
        );
        run_osascript_admin(&script)?;
        record_mesh_ca_install(ca_path)?;
        Ok(())
    }
    #[cfg(target_os = "linux")]
    {
        let dest = PathBuf::from("/usr/local/share/ca-certificates/dadi-mesh.crt");
        if dest.is_file() {
            if let (Ok(a), Ok(b)) = (fs::read(ca_path), fs::read(&dest)) {
                if a == b {
                    return Ok(());
                }
            }
        }
        let src = sh_single_quote(&ca_path.to_string_lossy());
        let script = format!(
            "mkdir -p /usr/local/share/ca-certificates && cp {src} /usr/local/share/ca-certificates/dadi-mesh.crt && update-ca-certificates"
        );
        let elevators = [
            ("pkexec", vec!["/bin/sh".into(), "-c".into(), script.clone()]),
            ("sudo", vec!["-n".into(), "/bin/sh".into(), "-c".into(), script]),
        ];
        let mut last = String::from("no pkexec/sudo");
        for (bin, args) in elevators {
            match Command::new(bin).args(&args).output() {
                Ok(o) if o.status.success() => return Ok(()),
                Ok(o) => {
                    last = format!(
                        "{bin}: {}",
                        String::from_utf8_lossy(&o.stderr).trim()
                    );
                }
                Err(e) => last = format!("{bin}: {e}"),
            }
        }
        Err(format!("admin approval required to trust mesh CA: {last}"))
    }
    #[cfg(target_os = "windows")]
    {
        let path = ca_path.to_string_lossy();
        let ps = format!("certutil -addstore -f Root {}", ps_quote(&path));
        let output = Command::new("powershell")
            .args(["-NoProfile", "-Command", &ps])
            .output()
            .map_err(|e| format!("certutil: {e}"))?;
        if !output.status.success() {
            return Err(format!(
                "admin approval required to trust mesh CA: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            ));
        }
        Ok(())
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
    {
        let _ = ca_path;
        Ok(())
    }
}

#[cfg(target_os = "macos")]
fn macos_mesh_ca_trusted(_ca_path: &Path) -> bool {
    let output = Command::new("/usr/bin/security")
        .args([
            "find-certificate",
            "-c",
            "dadi mesh CA",
            "/Library/Keychains/System.keychain",
        ])
        .output();
    matches!(output, Ok(o) if o.status.success())
}

/// True when a prior successful install stamped this exact PEM under sysmesh/.
#[cfg(target_os = "macos")]
fn mesh_ca_install_recorded(ca_path: &Path) -> bool {
    let Some(stamp) = ca_path.parent().map(|p| p.join("mesh-ca.installed")) else {
        return false;
    };
    match (fs::read(&stamp), fs::read(ca_path)) {
        (Ok(a), Ok(b)) => !a.is_empty() && a == b,
        _ => false,
    }
}

/// Records the trusted PEM so later joins skip `osascript` even if keychain lookup lags.
#[cfg(target_os = "macos")]
fn record_mesh_ca_install(ca_path: &Path) -> Result<(), String> {
    let stamp = ca_path
        .parent()
        .ok_or_else(|| "mesh CA path has no parent".to_string())?
        .join("mesh-ca.installed");
    fs::copy(ca_path, &stamp).map_err(|e| format!("stamp mesh CA install: {e}"))?;
    Ok(())
}

/// Reattach to a still-running admin-started `tailscaled` without another password prompt.
#[cfg(target_os = "macos")]
fn try_reuse_running_daemon(state_dir: &Path, socket: &Path) -> bool {
    let pid_path = state_dir.join("tailscaled.pid");
    let Ok(raw) = fs::read_to_string(&pid_path) else {
        return false;
    };
    let Ok(pid) = raw.trim().parse::<i32>() else {
        return false;
    };
    let alive = Command::new("/bin/kill")
        .args(["-0", &pid.to_string()])
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    if !alive {
        return false;
    }
    if socket.exists() {
        let _ = Command::new("/bin/chmod")
            .args(["666", &socket.to_string_lossy()])
            .status();
    }
    let deadline = Instant::now() + Duration::from_secs(3);
    while Instant::now() < deadline {
        if socket_live(socket) {
            return true;
        }
        thread::sleep(Duration::from_millis(100));
    }
    false
}

#[cfg(target_os = "macos")]
fn macos_magic_dns_resolver_ok() -> bool {
    fs::read_to_string("/etc/resolver/dadi")
        .map(|s| s.contains("100.100.100.100"))
        .unwrap_or(false)
}

#[cfg(target_os = "macos")]
fn run_osascript_admin(script: &str) -> Result<(), String> {
    let apple = format!(
        "do shell script \"{}\" with administrator privileges",
        apple_escape(script)
    );
    let output = Command::new("osascript")
        .arg("-e")
        .arg(&apple)
        .output()
        .map_err(|e| format!("osascript: {e}"))?;
    if !output.status.success() {
        return Err(format!(
            "admin approval required for MagicDNS (os.dadi): {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok(())
}

fn sh_single_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

/// Largest tailscaled log kept before the next start moves it to `tailscaled.log.1`.
#[cfg(unix)]
const LOG_ROTATE_BYTES: u64 = 5 * 1024 * 1024;

/// Shell step for the root start scripts: replaces `<log>.1` with the log once it exceeds
/// `LOG_ROTATE_BYTES`, so at most two files exist.
#[cfg(unix)]
fn rotate_log_step(log_path: &Path) -> String {
    let log = sh_single_quote(&log_path.to_string_lossy());
    let old = sh_single_quote(&format!("{}.1", log_path.to_string_lossy()));
    format!("if [ -f {log} ] && [ \"$(wc -c <{log})\" -gt {LOG_ROTATE_BYTES} ]; then mv -f {log} {old}; fi")
}

#[cfg(windows)]
fn ps_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

#[cfg(target_os = "macos")]
fn apple_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

#[cfg(test)]
mod tests {
    #[cfg(unix)]
    use super::rotate_log_step;
    use super::{key_spent, local_api_status_json_ok, mark_key_spent, parse_backend, Backend};

    #[test]
    fn setup_code_spent_only_after_it_joined() {
        let dir = std::env::temp_dir().join(format!("sysmesh-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(!key_spent(&dir, "first"));
        mark_key_spent(&dir, "first").unwrap();
        assert!(key_spent(&dir, "first"));
        assert!(!key_spent(&dir, "second"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn rotation_step_moves_an_oversized_log_aside() {
        let dir = std::env::temp_dir().join(format!("sysmesh-rotate-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let log = dir.join("tailscaled.log");
        let run = || {
            let st = std::process::Command::new("/bin/sh").arg("-c").arg(rotate_log_step(&log)).status().unwrap();
            assert!(st.success());
        };
        std::fs::write(&log, vec![b'a'; 1024]).unwrap();
        run();
        assert!(log.exists() && !dir.join("tailscaled.log.1").exists());
        std::fs::write(&log, vec![b'b'; 6 * 1024 * 1024]).unwrap();
        std::fs::write(dir.join("tailscaled.log.1"), b"older").unwrap();
        run();
        assert!(!log.exists());
        assert_eq!(std::fs::metadata(dir.join("tailscaled.log.1")).unwrap().len(), 6 * 1024 * 1024);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn backend_running_when_logged_in() {
        let stdout = br#"{"BackendState":"Running","Health":[]}"#;
        assert_eq!(parse_backend(stdout), Backend::Running);
    }

    #[test]
    fn backend_logged_out_on_cached_netmap() {
        let stdout = br#"{"BackendState":"Running","Health":["Unable to connect to the Tailscale coordination server to synchronize the state of your tailnet. Peer reachability might degrade over time.","You are logged out. The last login error was: authkey already used"]}"#;
        assert_eq!(
            parse_backend(stdout),
            Backend::LoggedOut(
                "You are logged out. The last login error was: authkey already used".into()
            )
        );
    }

    #[test]
    fn backend_down_when_needs_login() {
        let stdout = br#"{"BackendState":"NeedsLogin","AuthURL":""}"#;
        assert_eq!(parse_backend(stdout), Backend::Down);
    }

    #[test]
    fn local_api_ready_when_logged_out_json() {
        let stdout = br#"{"BackendState":"NeedsLogin","AuthURL":""}"#;
        assert!(local_api_status_json_ok(stdout));
    }

    #[test]
    fn local_api_not_ready_on_connection_noise() {
        let stdout = b"failed to connect to local tailscaled\n";
        assert!(!local_api_status_json_ok(stdout));
    }
}
