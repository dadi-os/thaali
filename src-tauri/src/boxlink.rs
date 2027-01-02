//! The device's one link to Nas: `GET /sync` over a WebSocket dialled from here.
//!
//! Like the terminal's socket (`pty.rs`) it cannot go through the webview or the local mesh proxy, so this module resolves the box through MagicDNS,
//! speaks the handshake without an `Origin`, and relays text frames both ways over a Tauri channel. The protocol itself (resume, ops and acks, the
//! loaded set, redial) is the page's (`src/shared/api/nas/link.ts`); what is kept here is what must not wait on the page: Nas's pings are answered at
//! once, and a link that has heard nothing for `SILENCE_LIMIT` is dropped so the page redials.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use tauri::ipc::{Channel, InvokeResponseBody};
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
/// Nas pings every 10 s; a link silent this long is half-open (sleep, a flapped tunnel).
const SILENCE_LIMIT: Duration = Duration::from_secs(25);
const SILENCE_CHECK: Duration = Duration::from_secs(5);
/// How a ping from Nas starts, as Nas encodes it; its answer is the same frame with `pong`.
const PING_PREFIX: &str = r#"{"type":"ping""#;

enum Command {
    Send(Vec<String>),
    Close { bye: bool },
}

/// The open links, by the session id `boxlink_open` handed to the page.
#[derive(Default)]
pub struct BoxLinkState {
    next: AtomicU32,
    sessions: Arc<Mutex<HashMap<u32, mpsc::UnboundedSender<Command>>>>,
}

impl BoxLinkState {
    fn send(&self, session: u32, command: Command) -> Result<(), String> {
        let sessions = self.sessions.lock().map_err(|_| "boxlink_state: poisoned".to_string())?;
        sessions
            .get(&session)
            .ok_or_else(|| format!("boxlink_gone: link {session} has ended"))?
            .send(command)
            .map_err(|_| format!("boxlink_gone: link {session} has ended"))
    }
}

fn control(events: &Channel<InvokeResponseBody>, body: serde_json::Value) {
    if let Err(err) = events.send(InvokeResponseBody::Json(body.to_string())) {
        logutil::emit_with("warn", &format!("boxlink: control event not delivered: {err}"), Some("boxlink_event_failed"));
    }
}

/// `boxlink_refused:<status>:<body>` for an answer Nas gave instead of upgrading; the body is its `{"error":{"type","message"}}` when it sent one.
fn refusal(response: &tokio_tungstenite::tungstenite::http::Response<Option<Vec<u8>>>) -> String {
    let body = response.body().as_deref().map(|body| String::from_utf8_lossy(body).into_owned()).unwrap_or_default();
    format!("boxlink_refused:{}:{}", response.status().as_u16(), body)
}

/// Opens the link to `host` (a `*.dadi` name) with `query` as the query of `GET /sync`. Resolves with the session id once the socket is up. Everything
/// after that arrives on `events` as JSON: first `{"type":"link_open","session"}`, then Nas's frames as it sent them (its pings excepted), and last
/// `{"type":"link_closed","code","reason"}`. A refusal before the upgrade rejects with `boxlink_refused:<status>:<body>`, any other failure with
/// `boxlink_dial_failed: <why>`.
#[tauri::command]
pub async fn boxlink_open(state: State<'_, BoxLinkState>, host: String, query: String, events: Channel<InvokeResponseBody>) -> Result<u32, String> {
    let (host, path) = meshproxy::split_mesh_target(&format!("/@{host}/sync?{query}"))?;
    let name = host.clone();
    let ip = tokio::task::spawn_blocking(move || meshproxy::magic_dns_a(&name))
        .await
        .map_err(|err| format!("boxlink_dial_failed: {err}"))??;
    let tcp = timeout(DIAL_TIMEOUT, TcpStream::connect((ip, 80)))
        .await
        .map_err(|_| format!("boxlink_dial_failed: {host} did not answer in {}s", DIAL_TIMEOUT.as_secs()))?
        .map_err(|err| format!("boxlink_dial_failed: {host}: {err}"))?;
    // Frames are small and each is wanted at once: an op must not wait for the previous one's acknowledgement.
    if let Err(err) = tcp.set_nodelay(true) {
        logutil::emit_with("warn", &format!("boxlink: TCP_NODELAY not set: {err}"), Some("boxlink_nodelay_failed"));
    }
    let request = format!("ws://{host}{path}")
        .into_client_request()
        .map_err(|err| format!("boxlink_dial_failed: {err}"))?;
    let (socket, _) = timeout(DIAL_TIMEOUT, tokio_tungstenite::client_async(request, tcp))
        .await
        .map_err(|_| "boxlink_dial_failed: the handshake timed out".to_string())?
        .map_err(|err| match err {
            tokio_tungstenite::tungstenite::Error::Http(response) => refusal(&response),
            other => format!("boxlink_dial_failed: {other}"),
        })?;

    let session = state.next.fetch_add(1, Ordering::SeqCst) + 1;
    let (commands, mut inbox) = mpsc::unbounded_channel();
    state.sessions.lock().map_err(|_| "boxlink_state: poisoned".to_string())?.insert(session, commands);
    logutil::emit_with("info", &format!("boxlink {session}: open"), Some("boxlink_open"));
    control(&events, serde_json::json!({"type": "link_open", "session": session}));
    let (mut write, mut read) = socket.split();
    let sessions = state.sessions.clone();
    tokio::spawn(async move {
        let mut heard = Instant::now();
        let mut check = interval(SILENCE_CHECK);
        let (code, reason): (u16, String) = loop {
            tokio::select! {
                frame = read.next() => {
                    heard = Instant::now();
                    match frame {
                        Some(Ok(Message::Text(text))) => {
                            if text.starts_with(PING_PREFIX) {
                                let pong = text.replacen("ping", "pong", 1);
                                if let Err(err) = write.send(Message::Text(pong.into())).await {
                                    break (0, err.to_string());
                                }
                            } else if let Err(err) = events.send(InvokeResponseBody::Json(text.to_string())) {
                                break (0, format!("the page stopped taking frames: {err}"));
                            }
                        }
                        Some(Ok(Message::Close(frame))) => break frame.map(|f| (u16::from(f.code), f.reason.to_string())).unwrap_or((0, "Nas closed the link".to_string())),
                        Some(Ok(_)) => {}
                        Some(Err(err)) => break (0, err.to_string()),
                        None => break (0, "the link ended".to_string()),
                    }
                }
                command = inbox.recv() => match command {
                    Some(Command::Send(frames)) => {
                        let mut failed = None;
                        for text in frames {
                            if let Err(err) = write.feed(Message::Text(text.into())).await {
                                failed = Some(err.to_string());
                                break;
                            }
                        }
                        if failed.is_none() {
                            failed = write.flush().await.err().map(|err| err.to_string());
                        }
                        if let Some(err) = failed {
                            break (0, err);
                        }
                    }
                    Some(Command::Close { bye }) => {
                        if bye {
                            let _ = write.send(Message::Text(r#"{"type":"bye"}"#.into())).await;
                        }
                        let _ = write.send(Message::Close(Some(CloseFrame { code: CloseCode::Normal, reason: "".into() }))).await;
                        break (1000, "closed here".to_string());
                    }
                    None => break (0, "the app let go of the link".to_string()),
                },
                _ = check.tick() => {
                    if heard.elapsed() > SILENCE_LIMIT {
                        break (0, format!("nothing heard for {}s", SILENCE_LIMIT.as_secs()));
                    }
                }
            }
        };
        if let Ok(mut held) = sessions.lock() {
            held.remove(&session);
        }
        logutil::emit_with(if code == 1000 { "info" } else { "warn" }, &format!("boxlink {session}: closed ({code}) {reason}"), Some("boxlink_closed"));
        control(&events, serde_json::json!({"type": "link_closed", "code": code, "reason": reason}));
    });
    Ok(session)
}

/// Writes `frames` to link `session`, in order and as one write.
#[tauri::command]
pub fn boxlink_send(state: State<'_, BoxLinkState>, session: u32, frames: Vec<String>) -> Result<(), String> {
    state.send(session, Command::Send(frames))
}

/// Closes link `session`; with `bye` Nas is told first that the device is leaving on purpose, so it lets go of what the device had loaded at once.
#[tauri::command]
pub fn boxlink_close(state: State<'_, BoxLinkState>, session: u32, bye: bool) -> Result<(), String> {
    match state.send(session, Command::Close { bye }) {
        Err(err) if err.starts_with("boxlink_gone") => Ok(()),
        other => other,
    }
}
