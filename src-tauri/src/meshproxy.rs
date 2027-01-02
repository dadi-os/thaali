//! Local HTTP proxy that dials `*.dadi` via Tailscale MagicDNS (`100.100.100.100`).
//!
//! Thaali's system `tailscaled` does not install an OS resolver, and macOS
//! `/etc/hosts` (Compose) maps those names to `127.0.0.1`. The frontend uses
//! `/@host/path` so the Host header stays the service name for Caddy.

use std::io::{BufRead, BufReader, ErrorKind, Read, Write};
use std::net::{
    Ipv4Addr, Shutdown, SocketAddr, SocketAddrV4, TcpListener, TcpStream, UdpSocket,
};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime};

use crate::logutil;

const MAGIC_DNS: Ipv4Addr = Ipv4Addr::new(100, 100, 100, 100);
const DNS_TIMEOUT: Duration = Duration::from_secs(3);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

static RUNNING: AtomicBool = AtomicBool::new(false);
static PORT: Mutex<Option<u16>> = Mutex::new(None);

/// Bind `127.0.0.1:0` and proxy `/@host/path` through MagicDNS.
pub fn start() -> Result<u16, String> {
    if RUNNING.load(Ordering::SeqCst) {
        if let Ok(guard) = PORT.lock() {
            if let Some(port) = *guard {
                return Ok(port);
            }
        }
    }

    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("mesh proxy bind: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("mesh proxy addr: {e}"))?
        .port();

    RUNNING.store(true, Ordering::SeqCst);
    if let Ok(mut guard) = PORT.lock() {
        *guard = Some(port);
    }

    thread::spawn(move || accept_loop(listener));
    logutil::emit("info", format!("mesh proxy listening 127.0.0.1:{port}"));
    Ok(port)
}

/// Stop accepting proxy connections.
pub fn stop() {
    RUNNING.store(false, Ordering::SeqCst);
    let port = PORT.lock().ok().and_then(|g| *g);
    if let Some(port) = port {
        let _ = TcpStream::connect_timeout(
            &SocketAddr::from(([127, 0, 0, 1], port)),
            Duration::from_millis(200),
        );
    }
    if let Ok(mut guard) = PORT.lock() {
        *guard = None;
    }
}

fn accept_loop(listener: TcpListener) {
    let _ = listener.set_nonblocking(false);
    for incoming in listener.incoming() {
        if !RUNNING.load(Ordering::SeqCst) {
            break;
        }
        match incoming {
            Ok(stream) => {
                thread::spawn(move || {
                    if let Err(err) = handle_client(stream) {
                        logutil::emit("error", format!("mesh proxy: {err}"));
                    }
                });
            }
            Err(_) => {
                if !RUNNING.load(Ordering::SeqCst) {
                    break;
                }
            }
        }
    }
}

/// How long an upstream connection may sit unused and still be reused. It is far below Caddy's own idle timeout, and is measured on the wall clock so
/// time asleep counts: a connection from before a sleep is never trusted.
const IDLE_MAX: Duration = Duration::from_secs(45);
/// The most idle connections kept per service.
const IDLE_PER_HOST: usize = 6;

struct Idle {
    host: String,
    stream: TcpStream,
    since: SystemTime,
}

/// Upstream connections whose response was read to its end, kept for the next request to the same service: a new connection costs a round trip to
/// the box before the request can even leave.
static IDLE: Mutex<Vec<Idle>> = Mutex::new(Vec::new());

/// Whether an idle connection is still open with nothing waiting on it: the peer has neither closed it nor sent bytes nobody asked for.
fn still_open(stream: &TcpStream) -> bool {
    if stream.set_nonblocking(true).is_err() {
        return false;
    }
    let mut probe = [0u8; 1];
    let open = matches!(stream.peek(&mut probe), Err(ref err) if err.kind() == ErrorKind::WouldBlock);
    stream.set_nonblocking(false).is_ok() && open
}

/// The most recently used idle connection to `host` that is still good, dropping the ones that are not.
fn take_idle(host: &str) -> Option<TcpStream> {
    let mut idle = IDLE.lock().ok()?;
    idle.retain(|held| held.since.elapsed().map(|age| age < IDLE_MAX).unwrap_or(false));
    while let Some(at) = idle.iter().rposition(|held| held.host == host) {
        let held = idle.remove(at);
        if still_open(&held.stream) {
            return Some(held.stream);
        }
    }
    None
}

fn keep_idle(host: &str, stream: TcpStream) {
    let Ok(mut idle) = IDLE.lock() else { return };
    if idle.iter().filter(|held| held.host == host).count() >= IDLE_PER_HOST {
        if let Some(at) = idle.iter().position(|held| held.host == host) {
            idle.remove(at);
        }
    }
    idle.push(Idle { host: host.to_string(), stream, since: SystemTime::now() });
}

fn dial(host: &str) -> Result<TcpStream, String> {
    let ip = magic_dns_a(host)?;
    let addr = SocketAddr::V4(SocketAddrV4::new(ip, 80));
    let stream = TcpStream::connect_timeout(&addr, CONNECT_TIMEOUT).map_err(|e| format!("mesh proxy dial {host} ({ip}): {e}"))?;
    let _ = stream.set_nodelay(true);
    Ok(stream)
}

/// One request as it is sent upstream.
struct Outgoing {
    host: String,
    head_request: bool,
    /// Safe to send a second time when a reused connection turns out to be dead before answering.
    repeatable: bool,
    bytes: Vec<u8>,
}

fn handle_client(mut client: TcpStream) -> Result<(), String> {
    let request = match read_request(&mut client) {
        Ok(request) => request,
        Err(err) => {
            write_status(&mut client, 502, &err);
            return Err(err);
        }
    };
    let result = relay(&mut client, &request);
    if let Err(Refused::BeforeAnswer(err)) = &result {
        write_status(&mut client, 502, err);
    }
    let _ = client.shutdown(Shutdown::Both);
    result.map_err(|err| match err {
        Refused::BeforeAnswer(err) | Refused::Midway(err) => err,
    })
}

/// Why a request was not relayed: before the client was sent anything (it can still be told 502), or part way through the answer.
enum Refused {
    BeforeAnswer(String),
    Midway(String),
}

/// Sends `request` upstream, on an idle connection when one is kept, and relays the answer to `client`. A reused connection that fails before it
/// answers anything is replaced by a new one once, for a request that is safe to repeat.
fn relay(client: &mut TcpStream, request: &Outgoing) -> Result<(), Refused> {
    let mut reused = take_idle(&request.host);
    loop {
        let was_idle = reused.is_some();
        let upstream = match reused.take() {
            Some(stream) => stream,
            None => dial(&request.host).map_err(Refused::BeforeAnswer)?,
        };
        let watch = watch_hangup(client, &upstream);
        let mut reader = BufReader::new(upstream.try_clone().map_err(|e| Refused::BeforeAnswer(format!("mesh proxy clone: {e}")))?);
        let head = (&upstream)
            .write_all(&request.bytes)
            .map_err(|e| format!("mesh proxy write: {e}"))
            .and_then(|()| read_head(&mut reader));
        let head = match head {
            Ok(head) => head,
            Err(err) => {
                watch.settled.store(true, Ordering::SeqCst);
                let _ = upstream.shutdown(Shutdown::Both);
                if watch.hung.load(Ordering::SeqCst) {
                    return Ok(());
                }
                if was_idle && request.repeatable {
                    continue;
                }
                return Err(Refused::BeforeAnswer(err));
            }
        };
        let answer = Answer::of(&head, request.head_request).map_err(Refused::BeforeAnswer)?;
        let outcome = answer.relay(&head, &mut reader, client);
        watch.settled.store(true, Ordering::SeqCst);
        return match outcome {
            Ok(true) if !watch.hung.load(Ordering::SeqCst) && reader.buffer().is_empty() => {
                keep_idle(&request.host, upstream);
                Ok(())
            }
            Ok(_) => {
                let _ = upstream.shutdown(Shutdown::Both);
                Ok(())
            }
            Err(_) if watch.hung.load(Ordering::SeqCst) => Ok(()),
            Err(err) => {
                let _ = upstream.shutdown(Shutdown::Both);
                Err(Refused::Midway(err))
            }
        };
    }
}

/// Closes `upstream` as soon as the client hangs up, and says whether it did (`hung`). Without it a long response (a tab's video stream, an event
/// stream) would keep its service connection open until the service next wrote, so Nas would go on counting a stream the webview had aborted. Once
/// the answer has been relayed the proxy sets `settled`, and the client closing after that leaves the connection alone, to be reused.
struct Hangup {
    hung: Arc<AtomicBool>,
    settled: Arc<AtomicBool>,
}

fn watch_hangup(client: &TcpStream, upstream: &TcpStream) -> Hangup {
    let watch = Hangup { hung: Arc::new(AtomicBool::new(false)), settled: Arc::new(AtomicBool::new(false)) };
    let (Ok(mut client), Ok(upstream)) = (client.try_clone(), upstream.try_clone()) else {
        logutil::emit("warn", "mesh proxy: cannot watch the client for hangup".to_string());
        return watch;
    };
    let (hung, settled) = (watch.hung.clone(), watch.settled.clone());
    thread::spawn(move || {
        let mut sink = [0u8; 1024];
        while matches!(client.read(&mut sink), Ok(n) if n > 0) {}
        if !settled.load(Ordering::SeqCst) {
            hung.store(true, Ordering::SeqCst);
            let _ = upstream.shutdown(Shutdown::Both);
        }
    });
    watch
}

/// Reads one request from the webview and turns it into the bytes sent upstream.
fn read_request(client: &mut TcpStream) -> Result<Outgoing, String> {
    let (header_bytes, leftover) = read_until_double_crlf(client)?;
    let header = std::str::from_utf8(&header_bytes)
        .map_err(|_| "mesh proxy: request is not UTF-8".to_string())?;
    let (method, target, rest_headers) = parse_request_line(header)?;
    let (host, path) = split_mesh_target(target)?;

    let content_len = content_length(rest_headers)?;
    let mut body = leftover;
    if content_len > body.len() {
        let mut extra = vec![0u8; content_len - body.len()];
        client
            .read_exact(&mut extra)
            .map_err(|e| format!("mesh proxy read body: {e}"))?;
        body.extend_from_slice(&extra);
    } else {
        body.truncate(content_len);
    }

    let forwarded = rewrite_headers(rest_headers, &host);
    let mut bytes = format!("{method} {path} HTTP/1.1\r\n{forwarded}\r\n").into_bytes();
    bytes.extend_from_slice(&body);
    Ok(Outgoing {
        head_request: method == "HEAD",
        repeatable: matches!(method, "GET" | "HEAD" | "PUT" | "DELETE" | "OPTIONS"),
        host,
        bytes,
    })
}

/// The status line and headers of an answer, through the blank line.
fn read_head(reader: &mut BufReader<TcpStream>) -> Result<Vec<u8>, String> {
    let mut head = Vec::new();
    loop {
        let before = head.len();
        let n = reader.read_until(b'\n', &mut head).map_err(|e| format!("mesh proxy upstream read: {e}"))?;
        if n == 0 {
            return Err("mesh proxy: the service closed the connection before answering".to_string());
        }
        if &head[before..] == b"\r\n" || &head[before..] == b"\n" {
            return Ok(head);
        }
        if head.len() > 64 * 1024 {
            return Err("mesh proxy: response headers too large".to_string());
        }
    }
}

/// How an answer's body ends, which decides how it is relayed and whether its connection can be used again.
#[derive(Debug, PartialEq)]
enum Answer {
    /// No body (a HEAD's answer, 204, 304).
    Empty,
    Length(u64),
    Chunked,
    /// The body runs until the service closes (or forever: a stream). The connection is never reused.
    UntilClose,
}

impl Answer {
    fn of(head: &[u8], head_request: bool) -> Result<Answer, String> {
        let text = std::str::from_utf8(head).map_err(|_| "mesh proxy: response headers are not UTF-8".to_string())?;
        let mut lines = text.split("\r\n");
        let status: u16 = lines
            .next()
            .and_then(|line| line.split_whitespace().nth(1))
            .and_then(|code| code.parse().ok())
            .ok_or_else(|| "mesh proxy: the service's answer has no status".to_string())?;
        let mut length = None;
        let mut chunked = false;
        let mut closing = false;
        for line in lines {
            let Some((name, value)) = line.split_once(':') else { continue };
            let value = value.trim();
            if name.eq_ignore_ascii_case("content-length") {
                length = Some(value.parse::<u64>().map_err(|_| format!("mesh proxy: invalid Content-Length {value} in the answer"))?);
            } else if name.eq_ignore_ascii_case("transfer-encoding") {
                chunked = value.to_ascii_lowercase().contains("chunked");
            } else if name.eq_ignore_ascii_case("connection") {
                closing = value.to_ascii_lowercase().contains("close");
            }
        }
        Ok(if status < 200 || closing {
            Answer::UntilClose
        } else if head_request || status == 204 || status == 304 {
            Answer::Empty
        } else if chunked {
            Answer::Chunked
        } else {
            length.map(Answer::Length).unwrap_or(Answer::UntilClose)
        })
    }

    /// Relays the answer to `client`, who is told the proxy closes its side after it. True when the body was read to its end, so the upstream
    /// connection is free for another request.
    fn relay(&self, head: &[u8], reader: &mut BufReader<TcpStream>, client: &mut TcpStream) -> Result<bool, String> {
        const GONE: &str = "mesh proxy: the client went away";
        let gone = |_: std::io::Error| GONE.to_string();
        client.write_all(&closing_head(head)).map_err(gone)?;
        let read = |e: std::io::Error| format!("mesh proxy upstream read: {e}");
        match self {
            Answer::Empty => Ok(true),
            Answer::Length(length) => {
                let sent = copy_through(&mut reader.take(*length), client).map_err(read)?;
                if sent.1 {
                    return Err(GONE.to_string());
                }
                if sent.0 != *length {
                    return Err("mesh proxy: the service closed the connection part way through its answer".to_string());
                }
                Ok(true)
            }
            Answer::Chunked => loop {
                let mut line = Vec::new();
                if reader.read_until(b'\n', &mut line).map_err(read)? == 0 {
                    return Err("mesh proxy: the service closed the connection part way through its answer".to_string());
                }
                client.write_all(&line).map_err(gone)?;
                let size = std::str::from_utf8(&line)
                    .ok()
                    .and_then(|text| u64::from_str_radix(text.trim().split(';').next().unwrap_or("").trim(), 16).ok())
                    .ok_or_else(|| "mesh proxy: a malformed chunk in the service's answer".to_string())?;
                if size == 0 {
                    // Trailers, if any, then the blank line that ends the body.
                    loop {
                        let mut trailer = Vec::new();
                        if reader.read_until(b'\n', &mut trailer).map_err(read)? == 0 {
                            return Err("mesh proxy: the service closed the connection part way through its answer".to_string());
                        }
                        client.write_all(&trailer).map_err(gone)?;
                        if trailer == b"\r\n" || trailer == b"\n" {
                            return Ok(true);
                        }
                    }
                }
                let sent = copy_through(&mut reader.take(size + 2), client).map_err(read)?;
                if sent.1 {
                    return Err(GONE.to_string());
                }
                if sent.0 != size + 2 {
                    return Err("mesh proxy: the service closed the connection part way through its answer".to_string());
                }
            },
            Answer::UntilClose => {
                copy_through(reader, client).map_err(read)?;
                Ok(false)
            }
        }
    }
}

/// Copies `from` to `client` as it arrives, until `from` ends. Returns how many bytes were copied and whether the client stopped taking them.
fn copy_through(from: &mut impl Read, client: &mut TcpStream) -> std::io::Result<(u64, bool)> {
    let mut buf = [0u8; 8192];
    let mut copied = 0u64;
    loop {
        let n = match from.read(&mut buf) {
            Ok(0) => return Ok((copied, false)),
            Ok(n) => n,
            Err(err) if err.kind() == ErrorKind::Interrupted => continue,
            Err(err) => return Err(err),
        };
        if client.write_all(&buf[..n]).is_err() {
            return Ok((copied, true));
        }
        copied += n as u64;
    }
}

/// The answer's head as the webview gets it: the proxy serves one request per client connection, so it says `Connection: close` whatever the
/// service said about its own.
fn closing_head(head: &[u8]) -> Vec<u8> {
    let text = String::from_utf8_lossy(head);
    let mut out = String::with_capacity(text.len() + 24);
    for (at, line) in text.split("\r\n").enumerate() {
        if line.is_empty() {
            continue;
        }
        if at > 0 {
            let name = line.split(':').next().unwrap_or("");
            if name.eq_ignore_ascii_case("connection") || name.eq_ignore_ascii_case("keep-alive") {
                continue;
            }
        }
        out.push_str(line);
        out.push_str("\r\n");
    }
    out.push_str("Connection: close\r\n\r\n");
    out.into_bytes()
}

fn write_status(client: &mut TcpStream, status: u16, body: &str) {
    let reason = match status {
        502 => "Bad Gateway",
        _ => "Error",
    };
    let resp = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = client.write_all(resp.as_bytes());
}

fn read_until_double_crlf(stream: &mut TcpStream) -> Result<(Vec<u8>, Vec<u8>), String> {
    let mut buf = Vec::new();
    let mut tmp = [0u8; 1024];
    loop {
        let n = stream
            .read(&mut tmp)
            .map_err(|e| format!("mesh proxy read: {e}"))?;
        if n == 0 {
            return Err("mesh proxy: client closed before headers".into());
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(pos) = find_subslice(&buf, b"\r\n\r\n") {
            let headers = buf[..pos + 4].to_vec();
            let rest = buf[pos + 4..].to_vec();
            return Ok((headers, rest));
        }
        if buf.len() > 64 * 1024 {
            return Err("mesh proxy: headers too large".into());
        }
    }
}

fn parse_request_line(header: &str) -> Result<(&str, &str, &str), String> {
    let (line, rest) = header
        .split_once("\r\n")
        .ok_or_else(|| "mesh proxy: missing request line".to_string())?;
    let mut parts = line.split_whitespace();
    let method = parts
        .next()
        .ok_or_else(|| "mesh proxy: missing method".to_string())?;
    let target = parts
        .next()
        .ok_or_else(|| "mesh proxy: missing target".to_string())?;
    Ok((method, target, rest))
}

/// Maps `/@hath.dadi/agents` (optional query) to host + path.
pub fn split_mesh_target(target: &str) -> Result<(String, String), String> {
    let (path, query) = target
        .split_once('?')
        .map(|(p, q)| (p, Some(q)))
        .unwrap_or((target, None));
    let rest = path
        .strip_prefix("/@")
        .ok_or_else(|| "mesh path must be /@host/...".to_string())?;
    let (host, rem) = match rest.split_once('/') {
        Some((h, r)) => (h, format!("/{r}")),
        None => (rest, "/".to_string()),
    };
    if host.is_empty() || !host.ends_with(".dadi") || host.contains(':') {
        return Err(format!("invalid mesh host {host}"));
    }
    let path = match query {
        Some(q) => format!("{rem}?{q}"),
        None => rem,
    };
    Ok((host.to_string(), path))
}

/// Content-Length of a request, 0 when the header is absent; a malformed value is an error.
fn content_length(headers: &str) -> Result<usize, String> {
    for line in headers.split("\r\n") {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        if name.eq_ignore_ascii_case("content-length") {
            return value
                .trim()
                .parse()
                .map_err(|_| format!("mesh proxy: invalid Content-Length {}", value.trim()));
        }
    }
    Ok(0)
}

fn rewrite_headers(headers: &str, host: &str) -> String {
    let mut out = format!("Host: {host}\r\n");
    for line in headers.split("\r\n") {
        if line.is_empty() {
            continue;
        }
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        if name.eq_ignore_ascii_case("host")
            || name.eq_ignore_ascii_case("connection")
            || name.eq_ignore_ascii_case("proxy-connection")
            || name.eq_ignore_ascii_case("transfer-encoding")
            || name.eq_ignore_ascii_case("keep-alive")
        {
            continue;
        }
        out.push_str(name);
        out.push_str(": ");
        out.push_str(value.trim());
        out.push_str("\r\n");
    }
    out
}

fn find_subslice(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

/// Resolve `name` with an A query to Tailscale MagicDNS. Loopback is rejected.
pub fn magic_dns_a(name: &str) -> Result<Ipv4Addr, String> {
    let qname = encode_qname(name)?;
    let id = 0x4d44u16;
    let mut query = Vec::with_capacity(12 + qname.len() + 4);
    query.extend_from_slice(&id.to_be_bytes());
    query.extend_from_slice(&0x0100u16.to_be_bytes());
    query.extend_from_slice(&1u16.to_be_bytes());
    query.extend_from_slice(&0u16.to_be_bytes());
    query.extend_from_slice(&0u16.to_be_bytes());
    query.extend_from_slice(&0u16.to_be_bytes());
    query.extend_from_slice(&qname);
    query.extend_from_slice(&1u16.to_be_bytes());
    query.extend_from_slice(&1u16.to_be_bytes());

    let sock = UdpSocket::bind("0.0.0.0:0").map_err(|e| format!("MagicDNS bind: {e}"))?;
    sock.set_read_timeout(Some(DNS_TIMEOUT))
        .map_err(|e| format!("MagicDNS timeout: {e}"))?;
    sock.send_to(&query, SocketAddr::from((MAGIC_DNS, 53)))
        .map_err(|e| format!("MagicDNS send {name}: {e}"))?;

    let mut buf = [0u8; 512];
    let (n, _) = sock
        .recv_from(&mut buf)
        .map_err(|e| format!("MagicDNS recv {name}: {e}"))?;
    parse_a_record(&buf[..n], id, name)
}

fn encode_qname(name: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    for label in name.trim_end_matches('.').split('.') {
        if label.is_empty() || label.len() > 63 {
            return Err(format!("bad DNS label in {name}"));
        }
        out.push(u8::try_from(label.len()).map_err(|_| format!("bad DNS label in {name}"))?);
        out.extend_from_slice(label.as_bytes());
    }
    out.push(0);
    Ok(out)
}

fn parse_a_record(msg: &[u8], id: u16, name: &str) -> Result<Ipv4Addr, String> {
    if msg.len() < 12 {
        return Err(format!("MagicDNS short response for {name}"));
    }
    let got_id = u16::from_be_bytes([msg[0], msg[1]]);
    if got_id != id {
        return Err(format!("MagicDNS id mismatch for {name}"));
    }
    let flags = u16::from_be_bytes([msg[2], msg[3]]);
    let rcode = flags & 0x000f;
    if rcode != 0 {
        return Err(format!("MagicDNS rcode {rcode} for {name}"));
    }
    let qd = u16::from_be_bytes([msg[4], msg[5]]) as usize;
    let an = u16::from_be_bytes([msg[6], msg[7]]) as usize;
    let mut i = 12usize;
    for _ in 0..qd {
        i = skip_name(msg, i)?;
        i = i.checked_add(4).ok_or_else(|| format!("MagicDNS question overflow for {name}"))?;
        if i > msg.len() {
            return Err(format!("MagicDNS truncated question for {name}"));
        }
    }
    for _ in 0..an {
        i = skip_name(msg, i)?;
        if i + 10 > msg.len() {
            return Err(format!("MagicDNS truncated answer for {name}"));
        }
        let typ = u16::from_be_bytes([msg[i], msg[i + 1]]);
        let rdlen = u16::from_be_bytes([msg[i + 8], msg[i + 9]]) as usize;
        i += 10;
        if i + rdlen > msg.len() {
            return Err(format!("MagicDNS truncated rdata for {name}"));
        }
        if typ == 1 && rdlen == 4 {
            let ip = Ipv4Addr::new(msg[i], msg[i + 1], msg[i + 2], msg[i + 3]);
            if ip.is_loopback() {
                return Err(format!(
                    "MagicDNS returned loopback for {name} — extra_records are missing"
                ));
            }
            return Ok(ip);
        }
        i += rdlen;
    }
    Err(format!("MagicDNS has no A record for {name}"))
}

fn skip_name(msg: &[u8], mut i: usize) -> Result<usize, String> {
    let mut hops = 0;
    loop {
        if hops > 16 || i >= msg.len() {
            return Err("MagicDNS name overflow".into());
        }
        let len = msg[i];
        if len == 0 {
            return Ok(i + 1);
        }
        if len & 0xc0 == 0xc0 {
            if i + 1 >= msg.len() {
                return Err("MagicDNS truncated pointer".into());
            }
            return Ok(i + 2);
        }
        i += 1 + len as usize;
        hops += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::{keep_idle, read_head, split_mesh_target, still_open, take_idle, watch_hangup, Answer};
    use std::io::{BufReader, Read};
    use std::net::{TcpListener, TcpStream};
    use std::sync::atomic::Ordering;
    use std::time::Duration;

    fn pair() -> (TcpStream, TcpStream) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let near = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        let (far, _) = listener.accept().unwrap();
        (near, far)
    }

    #[test]
    fn a_client_hangup_closes_the_upstream_at_once() {
        let (webview, client) = pair();
        let (upstream, service) = pair();
        let watch = watch_hangup(&client, &upstream);
        drop(webview);
        let mut service = service;
        service.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        let mut buf = [0u8; 8];
        assert_eq!(service.read(&mut buf).unwrap(), 0, "the service sees the stream closed");
        assert!(watch.hung.load(Ordering::SeqCst));
    }

    #[test]
    fn a_client_closing_after_its_answer_leaves_the_upstream_open() {
        let (webview, client) = pair();
        let (upstream, service) = pair();
        let watch = watch_hangup(&client, &upstream);
        watch.settled.store(true, Ordering::SeqCst);
        drop(webview);
        std::thread::sleep(Duration::from_millis(100));
        assert!(!watch.hung.load(Ordering::SeqCst));
        assert!(still_open(&upstream), "the connection is kept for the next request");
        drop(service);
        std::thread::sleep(Duration::from_millis(50));
        assert!(!still_open(&upstream), "a connection the service closed is not reused");
    }

    #[test]
    fn an_answer_says_how_its_body_ends() {
        let of = |head: &str, head_request| Answer::of(head.as_bytes(), head_request).unwrap();
        assert_eq!(of("HTTP/1.1 200 OK\r\nContent-Length: 16\r\n\r\n", false), Answer::Length(16));
        assert_eq!(of("HTTP/1.1 200 OK\r\ncontent-length: 16\r\n\r\n", true), Answer::Empty);
        assert_eq!(of("HTTP/1.1 204 No Content\r\n\r\n", false), Answer::Empty);
        assert_eq!(of("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n", false), Answer::Chunked);
        assert_eq!(of("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\n", false), Answer::UntilClose);
        assert_eq!(of("HTTP/1.1 200 OK\r\nContent-Length: 3\r\nConnection: close\r\n\r\n", false), Answer::UntilClose);
    }

    /// A service that answers every request on one connection, counting the connections it accepted.
    fn service(answers: Vec<&'static str>) -> (std::net::SocketAddr, std::sync::Arc<std::sync::atomic::AtomicUsize>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let accepted = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let count = accepted.clone();
        std::thread::spawn(move || {
            let mut answers = answers.into_iter();
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                count.fetch_add(1, Ordering::SeqCst);
                loop {
                    if super::read_until_double_crlf(&mut stream).is_err() {
                        break;
                    }
                    let Some(answer) = answers.next() else { return };
                    if std::io::Write::write_all(&mut stream, answer.as_bytes()).is_err() {
                        break;
                    }
                }
            }
        });
        (addr, accepted)
    }

    /// Relays one GET over `upstream` as the proxy does, and returns what the webview read and whether the connection was left reusable.
    fn relay_one(upstream: &TcpStream) -> (String, bool) {
        let (mut webview, mut client) = pair();
        std::io::Write::write_all(&mut &*upstream, b"GET /x HTTP/1.1\r\nHost: nas.dadi\r\n\r\n").unwrap();
        let mut reader = BufReader::new(upstream.try_clone().unwrap());
        let head = read_head(&mut reader).unwrap();
        let answer = Answer::of(&head, false).unwrap();
        let reusable = answer.relay(&head, &mut reader, &mut client).unwrap() && reader.buffer().is_empty();
        drop(client);
        let mut got = String::new();
        webview.read_to_string(&mut got).unwrap();
        (got, reusable)
    }

    #[test]
    fn answers_with_a_length_or_chunks_leave_the_connection_for_the_next_request() {
        let (addr, accepted) = service(vec![
            "HTTP/1.1 200 OK\r\nContent-Length: 5\r\nKeep-Alive: timeout=5\r\n\r\nhello",
            "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n",
            "HTTP/1.1 204 No Content\r\n\r\n",
        ]);
        let upstream = TcpStream::connect(addr).unwrap();
        let (first, reusable) = relay_one(&upstream);
        assert!(reusable);
        assert_eq!(first, "HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nhello");
        let (second, reusable) = relay_one(&upstream);
        assert!(reusable);
        assert!(second.ends_with("5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n"), "{second}");
        let (third, reusable) = relay_one(&upstream);
        assert!(reusable);
        assert!(third.starts_with("HTTP/1.1 204"));
        assert_eq!(accepted.load(Ordering::SeqCst), 1, "three requests used one connection");
    }

    #[test]
    fn idle_connections_are_kept_by_service_and_dropped_once_closed() {
        let (addr, _) = service(vec![]);
        let kept = TcpStream::connect(addr).unwrap();
        let local = kept.local_addr().unwrap();
        keep_idle("reuse-test.dadi", kept);
        assert!(take_idle("other-test.dadi").is_none());
        assert_eq!(take_idle("reuse-test.dadi").unwrap().local_addr().unwrap(), local);
        assert!(take_idle("reuse-test.dadi").is_none(), "a connection is handed out once");

        let (client, server) = pair();
        keep_idle("closed-test.dadi", client);
        drop(server);
        std::thread::sleep(Duration::from_millis(50));
        assert!(take_idle("closed-test.dadi").is_none());
    }

    #[test]
    fn split_mesh_target_strips_at_prefix() {
        let (host, path) = split_mesh_target("/@hath.dadi/events").unwrap();
        assert_eq!(host, "hath.dadi");
        assert_eq!(path, "/events");
    }

    #[test]
    fn split_mesh_target_keeps_query() {
        let (host, path) = split_mesh_target("/@nas.dadi/status?full=1").unwrap();
        assert_eq!(host, "nas.dadi");
        assert_eq!(path, "/status?full=1");
    }

    #[test]
    fn split_mesh_target_rejects_non_dadi() {
        assert!(split_mesh_target("/@example.com/x").is_err());
        assert!(split_mesh_target("/health").is_err());
    }
}
