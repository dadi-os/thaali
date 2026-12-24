//! The terminal tab's attachment to Nas: `GET /web/tabs/{id}/pty` over a WebSocket dialled from here.
//!
//! The webview cannot do it itself: Nas refuses a browser `Origin` that is not its own host and has no CORS, and the local mesh proxy (`meshproxy.rs`)
//! is a one-way HTTP relay that neither upgrades nor may safely strip `Origin` (any web page could then reach a shell through it). This module resolves
//! the box through MagicDNS like the proxy does, speaks the handshake without an `Origin`, and relays frames over a Tauri channel: output as raw bytes,
//! control as JSON (`closed`, `dropped`). Input, resize and close come back as commands keyed by the session id `pty_open` returned.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use tauri::ipc::{Channel, InvokeBody, InvokeResponseBody, Request};
use tauri::State;
use tokio::net::TcpStream;
use tokio::sync::mpsc;
use tokio::time::{interval, timeout, Instant};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::Message;

use crate::{logutil, meshproxy};

const DIAL_TIMEOUT: Duration = Duration::from_secs(10);
/// Nas writes no pings of its own; this one finds a half-open path (sleep, a flapped tunnel) that no frame would announce.
const PING_EVERY: Duration = Duration::from_secs(15);
const SILENCE_LIMIT: Duration = Duration::from_secs(40);
/// Nas accepts at most 64 KiB in one input frame.
const INPUT_FRAME: usize = 64 * 1024;

enum Command {
    Input(Vec<u8>),
    Resize(u16, u16),
    Close,
}

/// The live attachments, by the session id `pty_open` handed to the page.
#[derive(Default)]
pub struct PtyState {
    next: AtomicU32,
    sessions: Arc<Mutex<HashMap<u32, mpsc::UnboundedSender<Command>>>>,
}

impl PtyState {
    fn send(&self, session: u32, command: Command) -> Result<(), String> {
        let sessions = self.sessions.lock().map_err(|_| "pty_state: poisoned".to_string())?;
        sessions
            .get(&session)
            .ok_or_else(|| format!("pty_session_gone: attachment {session} has ended"))?
            .send(command)
            .map_err(|_| format!("pty_session_gone: attachment {session} has ended"))
    }
}

fn control(events: &Channel<InvokeResponseBody>, body: serde_json::Value) {
    if let Err(err) = events.send(InvokeResponseBody::Json(body.to_string())) {
        logutil::emit_with("warn", &format!("pty: control event not delivered: {err}"), Some("pty_event_failed"));
    }
}

/// The `type: message` of a refusal Nas answered before the upgrade (`{"error":{"type","message"}}`), else its status.
fn refusal(response: &tokio_tungstenite::tungstenite::http::Response<Option<Vec<u8>>>) -> String {
    let status = response.status().as_u16();
    let parsed = response
        .body()
        .as_deref()
        .and_then(|body| serde_json::from_slice::<serde_json::Value>(body).ok());
    match parsed.as_ref().and_then(|value| value.get("error")) {
        Some(error) => format!(
            "{}: {}",
            error.get("type").and_then(|v| v.as_str()).unwrap_or("pty_refused"),
            error.get("message").and_then(|v| v.as_str()).unwrap_or("Nas refused the terminal")
        ),
        None => format!("pty_http_{status}: Nas answered {status} to the terminal"),
    }
}

/// Attaches to terminal tab `tab` on `host` (a `*.dadi` name) at `cols` x `rows`. Resolves with the session id once the socket is up; every later event
/// arrives on `events`. A refusal before the upgrade rejects with `<nas error type>: <message>` (`terminal_gone`, `tab_not_terminal`, `not_found`, ...).
#[tauri::command]
pub async fn pty_open(state: State<'_, PtyState>, host: String, tab: String, cols: u16, rows: u16, events: Channel<InvokeResponseBody>) -> Result<u32, String> {
    let (host, path) = meshproxy::split_mesh_target(&format!("/@{host}/web/tabs/{tab}/pty?cols={cols}&rows={rows}"))?;
    let name = host.clone();
    let ip = tokio::task::spawn_blocking(move || meshproxy::magic_dns_a(&name))
        .await
        .map_err(|err| format!("pty_dial_failed: {err}"))??;
    let tcp = timeout(DIAL_TIMEOUT, TcpStream::connect((ip, 80)))
        .await
        .map_err(|_| format!("pty_dial_failed: {host} did not answer in {}s", DIAL_TIMEOUT.as_secs()))?
        .map_err(|err| format!("pty_dial_failed: {host}: {err}"))?;
    let request = format!("ws://{host}{path}")
        .into_client_request()
        .map_err(|err| format!("pty_dial_failed: {err}"))?;
    let (socket, _) = timeout(DIAL_TIMEOUT, tokio_tungstenite::client_async(request, tcp))
        .await
        .map_err(|_| "pty_dial_failed: the handshake timed out".to_string())?
        .map_err(|err| match err {
            tokio_tungstenite::tungstenite::Error::Http(response) => refusal(&response),
            other => format!("pty_dial_failed: {other}"),
        })?;

    let session = state.next.fetch_add(1, Ordering::SeqCst) + 1;
    let (commands, mut inbox) = mpsc::unbounded_channel();
    state.sessions.lock().map_err(|_| "pty_state: poisoned".to_string())?.insert(session, commands);
    logutil::emit_with("info", &format!("pty {session}: attached to {tab} at {cols}x{rows}"), Some("pty_attached"));
    let (mut write, mut read) = socket.split();
    let sessions = state.sessions.clone();
    let tab_id = tab.clone();
    tokio::spawn(async move {
        let mut heard = Instant::now();
        let mut ping = interval(PING_EVERY);
        let ended = loop {
            tokio::select! {
                frame = read.next() => {
                    heard = Instant::now();
                    match frame {
                        Some(Ok(Message::Binary(bytes))) => {
                            if let Err(err) = events.send(InvokeResponseBody::Raw(bytes.to_vec())) {
                                break Err(format!("the page stopped taking output: {err}"));
                            }
                        }
                        Some(Ok(Message::Text(text))) => match serde_json::from_str::<serde_json::Value>(&text) {
                            Ok(value) if value.get("type").and_then(|v| v.as_str()) == Some("closed") => break Ok(value),
                            _ => break Err(format!("an unexpected text frame: {text}")),
                        },
                        Some(Ok(Message::Close(frame))) => break Err(format!("Nas closed the socket{}", frame.map(|f| format!(" ({})", f.code)).unwrap_or_default())),
                        Some(Ok(_)) => {}
                        Some(Err(err)) => break Err(err.to_string()),
                        None => break Err("the socket ended".to_string()),
                    }
                }
                command = inbox.recv() => match command {
                    Some(Command::Input(bytes)) => {
                        let mut failed = None;
                        for chunk in bytes.chunks(INPUT_FRAME) {
                            if let Err(err) = write.send(Message::Binary(chunk.to_vec().into())).await {
                                failed = Some(err.to_string());
                                break;
                            }
                        }
                        if let Some(err) = failed {
                            break Err(err);
                        }
                    }
                    Some(Command::Resize(cols, rows)) => {
                        let text = serde_json::json!({"type": "resize", "cols": cols, "rows": rows}).to_string();
                        if let Err(err) = write.send(Message::Text(text.into())).await {
                            break Err(err.to_string());
                        }
                    }
                    Some(Command::Close) | None => {
                        let _ = write.send(Message::Close(Some(CloseFrame { code: CloseCode::Normal, reason: "".into() }))).await;
                        break Ok(serde_json::Value::Null);
                    }
                },
                _ = ping.tick() => {
                    if heard.elapsed() > SILENCE_LIMIT {
                        break Err(format!("nothing heard for {}s", SILENCE_LIMIT.as_secs()));
                    }
                    if let Err(err) = write.send(Message::Ping(Vec::new().into())).await {
                        break Err(err.to_string());
                    }
                }
            }
        };
        if let Ok(mut held) = sessions.lock() {
            held.remove(&session);
        }
        match ended {
            Ok(closed) if closed.is_null() => logutil::emit_with("info", &format!("pty {session}: detached from {tab_id}"), Some("pty_detached")),
            Ok(closed) => {
                logutil::emit_with("info", &format!("pty {session}: {tab_id} ended"), Some("pty_ended"));
                control(&events, closed);
            }
            Err(reason) => {
                logutil::emit_with("warn", &format!("pty {session}: {tab_id} dropped: {reason}"), Some("pty_dropped"));
                control(&events, serde_json::json!({"type": "dropped", "reason": reason}));
            }
        }
    });
    Ok(session)
}

/// Types `request`'s raw body into attachment `session` (header `session`).
#[tauri::command]
pub fn pty_input(state: State<'_, PtyState>, request: Request<'_>) -> Result<(), String> {
    let session = session_of(&request)?;
    match request.body() {
        InvokeBody::Raw(bytes) => state.send(session, Command::Input(bytes.clone())),
        InvokeBody::Json(_) => Err("pty_bad_input: the body must be raw bytes".to_string()),
    }
}

fn session_of(request: &Request<'_>) -> Result<u32, String> {
    request
        .headers()
        .get("session")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse().ok())
        .ok_or_else(|| "pty_bad_input: the session header is missing".to_string())
}

/// Tells Nas this attachment's viewport changed.
#[tauri::command]
pub fn pty_resize(state: State<'_, PtyState>, session: u32, cols: u16, rows: u16) -> Result<(), String> {
    state.send(session, Command::Resize(cols, rows))
}

/// Detaches: the socket closes normally and the shell lives on.
#[tauri::command]
pub fn pty_close(state: State<'_, PtyState>, session: u32) -> Result<(), String> {
    match state.send(session, Command::Close) {
        Err(err) if err.starts_with("pty_session_gone") => Ok(()),
        other => other,
    }
}
