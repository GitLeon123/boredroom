#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use flate2::read::GzDecoder;
use std::env;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::process::{Command, Stdio};
use std::thread;
use std::time::Duration;

include!(concat!(env!("OUT_DIR"), "/embedded_assets.rs"));

const DEFAULT_PORT: u16 = 17365;
const FALLBACK_PORT_MAX: u16 = 17385;
const PING_PATH: &str = "/__boredroom_ping";
const PING_BODY: &[u8] = b"boredroom-desktop";
const MAX_HEADER_BYTES: usize = 32 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
struct CliConfig {
    port: u16,
    explicit_port: bool,
    no_browser: bool,
    show_help: bool,
    show_version: bool,
}

impl Default for CliConfig {
    fn default() -> Self {
        Self {
            port: DEFAULT_PORT,
            explicit_port: false,
            no_browser: false,
            show_help: false,
            show_version: false,
        }
    }
}

fn parse_args<I, S>(args: I) -> Result<CliConfig, String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut cfg = CliConfig::default();
    let mut iter = args.into_iter();
    while let Some(arg) = iter.next() {
        let arg = arg.as_ref();
        match arg {
            "--no-browser" => cfg.no_browser = true,
            "-h" | "--help" => cfg.show_help = true,
            "-V" | "--version" => cfg.show_version = true,
            "-p" | "--port" => {
                let raw = iter
                    .next()
                    .ok_or_else(|| "Missing port number after --port".to_string())?;
                cfg.port = raw
                    .as_ref()
                    .parse::<u16>()
                    .map_err(|_| format!("Invalid port number: {}", raw.as_ref()))?;
                cfg.explicit_port = true;
            }
            _ if arg.starts_with("--port=") => {
                let raw = &arg["--port=".len()..];
                cfg.port = raw
                    .parse::<u16>()
                    .map_err(|_| format!("Invalid port number: {raw}"))?;
                cfg.explicit_port = true;
            }
            other => {
                return Err(format!("Unknown argument: {other}"));
            }
        }
    }
    Ok(cfg)
}

fn print_usage() {
    eprintln!(
        "Boredroom Desktop v{}\n\n\
         USAGE:\n\
         \tboredroom [OPTIONS]\n\n\
         OPTIONS:\n\
         \t-p, --port <PORT>   Listen on a specific localhost port (default: {DEFAULT_PORT})\n\
         \t    --no-browser    Start the local server without opening an app window\n\
         \t-V, --version       Print version information\n\
         \t-h, --help          Print this help message",
        env!("CARGO_PKG_VERSION")
    );
}

fn main() {
    let config = match parse_args(env::args().skip(1)) {
        Ok(cfg) => cfg,
        Err(err) => {
            eprintln!("error: {err}");
            print_usage();
            std::process::exit(2);
        }
    };

    if config.show_help {
        print_usage();
        return;
    }

    if config.show_version {
        println!("boredroom {}", env!("CARGO_PKG_VERSION"));
        return;
    }

    // If a Boredroom desktop server is already running on the target port,
    // reuse its persistent origin (preserving IndexedDB/localStorage) and open a window.
    if config.port != 0 && is_boredroom_running(config.port) {
        let url = format!("http://127.0.0.1:{}/", config.port);
        if !config.no_browser {
            launch_app_window(&url);
        }
        return;
    }

    let listener = match bind_listener(config.port, config.explicit_port) {
        Ok(l) => l,
        Err(err) => {
            eprintln!("error: failed to bind local Boredroom server: {err}");
            std::process::exit(1);
        }
    };

    let bound_port = listener
        .local_addr()
        .map(|addr| addr.port())
        .unwrap_or(config.port);
    let url = format!("http://127.0.0.1:{bound_port}/");

    eprintln!("Boredroom desktop running at {url}");

    if !config.no_browser {
        launch_app_window(&url);
    }

    serve_forever(listener);
}

fn bind_listener(port: u16, explicit: bool) -> io::Result<TcpListener> {
    if explicit || port == 0 {
        return TcpListener::bind(("127.0.0.1", port));
    }

    if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)) {
        return Ok(listener);
    }

    for candidate in (port.saturating_add(1))..=FALLBACK_PORT_MAX {
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", candidate)) {
            return Ok(listener);
        }
    }

    TcpListener::bind(("127.0.0.1", 0))
}

fn is_boredroom_running(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(250)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));

    let req = format!(
        "GET {PING_PATH} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }

    let mut resp = Vec::new();
    let _ = stream.take(1024).read_to_end(&mut resp);
    let text = String::from_utf8_lossy(&resp);
    text.starts_with("HTTP/1.1 200") && text.contains("boredroom-desktop")
}

fn serve_forever(listener: TcpListener) {
    for stream in listener.incoming() {
        match stream {
            Ok(stream) => {
                thread::spawn(move || {
                    let _ = handle_connection(stream, ASSETS);
                });
            }
            Err(err) => {
                eprintln!("warning: accept error: {err}");
            }
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
struct ParsedRequest {
    method: String,
    path: String,
    accepts_gzip: bool,
}

fn handle_connection(mut stream: TcpStream, assets: &[EmbeddedAsset]) -> io::Result<()> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(30)));

    let Some(req) = read_request(&stream)? else {
        return Ok(());
    };

    let is_head = match req.method.as_str() {
        "GET" => false,
        "HEAD" => true,
        _ => {
            return write_simple_response(
                &mut stream,
                405,
                "Method Not Allowed",
                "text/plain; charset=utf-8",
                b"Method Not Allowed",
                false,
                "no-store",
            );
        }
    };

    let Some(clean_path) = normalize_request_path(&req.path) else {
        return write_simple_response(
            &mut stream,
            400,
            "Bad Request",
            "text/plain; charset=utf-8",
            b"Bad Request",
            is_head,
            "no-store",
        );
    };

    if clean_path == PING_PATH {
        return write_simple_response(
            &mut stream,
            200,
            "OK",
            "text/plain; charset=utf-8",
            PING_BODY,
            is_head,
            "no-store",
        );
    }

    let Some(asset) = resolve_asset(&clean_path, assets) else {
        return write_simple_response(
            &mut stream,
            404,
            "Not Found",
            "text/plain; charset=utf-8",
            b"Not Found",
            is_head,
            "no-store",
        );
    };

    let cache_control = if asset.path == "/index.html" {
        "no-cache"
    } else {
        "public, max-age=31536000, immutable"
    };

    if req.accepts_gzip {
        let headers = format!(
            "HTTP/1.1 200 OK\r\n\
             Content-Type: {}\r\n\
             Content-Encoding: gzip\r\n\
             Content-Length: {}\r\n\
             Vary: Accept-Encoding\r\n\
             Cache-Control: {}\r\n\
             X-Content-Type-Options: nosniff\r\n\
             Connection: close\r\n\r\n",
            asset.mime,
            asset.gzip_bytes.len(),
            cache_control
        );
        stream.write_all(headers.as_bytes())?;
        if !is_head {
            stream.write_all(asset.gzip_bytes)?;
        }
    } else if is_head {
        let headers = format!(
            "HTTP/1.1 200 OK\r\n\
             Content-Type: {}\r\n\
             Content-Length: {}\r\n\
             Vary: Accept-Encoding\r\n\
             Cache-Control: {}\r\n\
             X-Content-Type-Options: nosniff\r\n\
             Connection: close\r\n\r\n",
            asset.mime, asset.raw_len, cache_control
        );
        stream.write_all(headers.as_bytes())?;
    } else {
        let body = gunzip_bytes(asset.gzip_bytes)?;
        let headers = format!(
            "HTTP/1.1 200 OK\r\n\
             Content-Type: {}\r\n\
             Content-Length: {}\r\n\
             Vary: Accept-Encoding\r\n\
             Cache-Control: {}\r\n\
             X-Content-Type-Options: nosniff\r\n\
             Connection: close\r\n\r\n",
            asset.mime,
            body.len(),
            cache_control
        );
        stream.write_all(headers.as_bytes())?;
        stream.write_all(&body)?;
    }

    stream.flush()
}

fn write_simple_response(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    content_type: &str,
    body: &[u8],
    is_head: bool,
    cache_control: &str,
) -> io::Result<()> {
    let headers = format!(
        "HTTP/1.1 {status} {reason}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {}\r\n\
         Cache-Control: {cache_control}\r\n\
         X-Content-Type-Options: nosniff\r\n\
         Connection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(headers.as_bytes())?;
    if !is_head {
        stream.write_all(body)?;
    }
    stream.flush()
}

fn read_request(stream: &TcpStream) -> io::Result<Option<ParsedRequest>> {
    let mut reader = BufReader::new(stream.take(MAX_HEADER_BYTES as u64));
    let mut request_line = String::new();
    let n = reader.read_line(&mut request_line)?;
    if n == 0 {
        return Ok(None);
    }

    let mut parts = request_line.trim().split_whitespace();
    let Some(method) = parts.next() else {
        return Ok(None);
    };
    let Some(target) = parts.next() else {
        return Ok(None);
    };

    let mut accepts_gzip = false;
    let mut line = String::new();
    loop {
        line.clear();
        let read = reader.read_line(&mut line)?;
        if read == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("accept-encoding")
                && accept_encoding_allows_gzip(value)
            {
                accepts_gzip = true;
            }
        }
    }

    Ok(Some(ParsedRequest {
        method: method.to_string(),
        path: target.to_string(),
        accepts_gzip,
    }))
}

pub fn accept_encoding_allows_gzip(header_value: &str) -> bool {
    header_value.split(',').any(|token| {
        let mut parts = token.split(';');
        let encoding = parts.next().unwrap_or_default().trim();
        if !encoding.eq_ignore_ascii_case("gzip") {
            return false;
        }
        // Respect explicit q=0 rejection.
        for param in parts {
            if let Some((k, v)) = param.split_once('=') {
                if k.trim().eq_ignore_ascii_case("q") {
                    if let Ok(q) = v.trim().parse::<f32>() {
                        if q <= 0.0 {
                            return false;
                        }
                    }
                }
            }
        }
        true
    })
}

pub fn normalize_request_path(raw_target: &str) -> Option<String> {
    let without_query = raw_target
        .split(['?', '#'])
        .next()
        .unwrap_or("/");
    let decoded = percent_decode(without_query);
    if !decoded.starts_with('/') {
        return None;
    }
    if decoded.split('/').any(|seg| seg == "..") || decoded.contains('\\') {
        return None;
    }
    Some(decoded)
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

pub fn mime_for_path(path: &str) -> &'static str {
    let ext = path
        .rsplit('.')
        .next()
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "wasm" => "application/wasm",
        "css" => "text/css; charset=utf-8",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "json" => "application/json; charset=utf-8",
        "txt" => "text/plain; charset=utf-8",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}

fn is_static_asset_extension(path: &str) -> bool {
    let last_segment = path.rsplit('/').next().unwrap_or("");
    let Some((_, ext)) = last_segment.rsplit_once('.') else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "wasm"
            | "js"
            | "mjs"
            | "css"
            | "woff"
            | "woff2"
            | "ttf"
            | "otf"
            | "svg"
            | "png"
            | "jpg"
            | "jpeg"
            | "webp"
            | "ico"
            | "map"
            | "json"
            | "pdf"
    )
}

pub fn resolve_asset<'a>(path: &str, assets: &'a [EmbeddedAsset]) -> Option<&'a EmbeddedAsset> {
    let lookup = if path == "/" || path.is_empty() {
        "/index.html"
    } else {
        path
    };

    if let Some(found) = assets.iter().find(|a| a.path == lookup) {
        return Some(found);
    }

    if is_static_asset_extension(lookup) {
        return None;
    }

    // Single-page application fallback to /index.html.
    assets.iter().find(|a| a.path == "/index.html")
}

pub fn gunzip_bytes(compressed: &[u8]) -> io::Result<Vec<u8>> {
    let mut decoder = GzDecoder::new(compressed);
    let mut out = Vec::new();
    decoder.read_to_end(&mut out)?;
    Ok(out)
}

fn launch_app_window(url: &str) {
    #[cfg(target_os = "windows")]
    launch_windows(url);

    #[cfg(target_os = "linux")]
    launch_linux(url);

    #[cfg(target_os = "macos")]
    launch_macos(url);
}

#[cfg(target_os = "windows")]
fn launch_windows(url: &str) {
    use std::os::windows::process::CommandExt;
    use std::path::PathBuf;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let app_arg = format!("--app={url}");

    let mut candidates: Vec<PathBuf> = Vec::new();
    for env_key in ["ProgramFiles(x86)", "ProgramFiles", "LocalAppData"] {
        if let Ok(base) = env::var(env_key) {
            candidates.push(PathBuf::from(&base).join(r"Microsoft\Edge\Application\msedge.exe"));
            candidates.push(PathBuf::from(&base).join(r"Google\Chrome\Application\chrome.exe"));
            candidates.push(
                PathBuf::from(&base).join(r"BraveSoftware\Brave-Browser\Application\brave.exe"),
            );
        }
    }
    candidates.push(PathBuf::from("msedge.exe"));
    candidates.push(PathBuf::from("chrome.exe"));
    candidates.push(PathBuf::from("brave.exe"));

    for browser in candidates {
        if browser.is_absolute() && !browser.exists() {
            continue;
        }
        if Command::new(&browser)
            .args([app_arg.as_str(), "--window-size=1380,880"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .is_ok()
        {
            return;
        }
    }

    let _ = Command::new("cmd")
        .args(["/C", "start", "", url])
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
}

#[cfg(target_os = "linux")]
fn launch_linux(url: &str) {
    let app_arg = format!("--app={url}");
    let browsers = [
        "google-chrome",
        "google-chrome-stable",
        "chromium",
        "chromium-browser",
        "brave-browser",
        "microsoft-edge",
        "microsoft-edge-stable",
    ];

    for browser in browsers {
        if Command::new(browser)
            .args([app_arg.as_str(), "--window-size=1380,880"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .is_ok()
        {
            return;
        }
    }

    let _ = Command::new("xdg-open")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
}

#[cfg(target_os = "macos")]
fn launch_macos(url: &str) {
    let _ = Command::new("open")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::{write::GzEncoder, Compression};

    fn compress(data: &[u8]) -> Vec<u8> {
        let mut enc = GzEncoder::new(Vec::new(), Compression::default());
        enc.write_all(data).unwrap();
        enc.finish().unwrap()
    }

    #[test]
    fn mime_types_cover_web_and_wasm_assets() {
        assert_eq!(mime_for_path("/index.html"), "text/html; charset=utf-8");
        assert_eq!(mime_for_path("/app_bg.wasm"), "application/wasm");
        assert_eq!(
            mime_for_path("/app.js"),
            "application/javascript; charset=utf-8"
        );
        assert_eq!(mime_for_path("/styles.css"), "text/css; charset=utf-8");
        assert_eq!(mime_for_path("/assets/fonts/Inter.woff2"), "font/woff2");
        assert_eq!(mime_for_path("/logo.SVG"), "image/svg+xml");
        assert_eq!(mime_for_path("/data.json"), "application/json; charset=utf-8");
        assert_eq!(mime_for_path("/archive.bin"), "application/octet-stream");
    }

    #[test]
    fn route_resolution_handles_exact_spa_and_missing_static_assets() {
        let index_gz: &'static [u8] = Box::leak(compress(b"<html>ok</html>").into_boxed_slice());
        let wasm_gz: &'static [u8] = Box::leak(compress(b"\0asm").into_boxed_slice());
        let table = [
            EmbeddedAsset {
                path: "/index.html",
                mime: "text/html; charset=utf-8",
                gzip_bytes: index_gz,
                raw_len: 15,
            },
            EmbeddedAsset {
                path: "/boredroom.wasm",
                mime: "application/wasm",
                gzip_bytes: wasm_gz,
                raw_len: 4,
            },
        ];

        assert_eq!(resolve_asset("/", &table).unwrap().path, "/index.html");
        assert_eq!(
            resolve_asset("/index.html", &table).unwrap().path,
            "/index.html"
        );
        assert_eq!(
            resolve_asset("/boredroom.wasm", &table).unwrap().path,
            "/boredroom.wasm"
        );
        // Client-side routes fall back to /index.html.
        assert_eq!(resolve_asset("/typo", &table).unwrap().path, "/index.html");
        assert_eq!(
            resolve_asset("/cellmate/doc_1", &table).unwrap().path,
            "/index.html"
        );
        // Missing static files return None (404), not HTML.
        assert!(resolve_asset("/missing.wasm", &table).is_none());
        assert!(resolve_asset("/assets/fonts/nope.woff2", &table).is_none());
    }

    #[test]
    fn gzip_round_trip_and_embedded_assets_decompress_cleanly() {
        let sample = b"Boredroom: calm, local-first productivity built in Rust & WASM.";
        let gz = compress(sample);
        let decoded = gunzip_bytes(&gz).expect("gunzip sample");
        assert_eq!(decoded, sample);

        assert!(!ASSETS.is_empty(), "at least /index.html must be embedded");
        assert!(
            ASSETS.iter().any(|a| a.path == "/index.html"),
            "/index.html must exist in embedded ASSETS"
        );
        for asset in ASSETS {
            let plain = gunzip_bytes(asset.gzip_bytes)
                .unwrap_or_else(|e| panic!("failed to gunzip {}: {e}", asset.path));
            assert_eq!(
                plain.len(),
                asset.raw_len,
                "raw_len mismatch for {}",
                asset.path
            );
        }
    }

    #[test]
    fn accept_encoding_and_path_normalization() {
        assert!(accept_encoding_allows_gzip("gzip, deflate, br"));
        assert!(accept_encoding_allows_gzip("br, GZIP;q=0.8"));
        assert!(!accept_encoding_allows_gzip("deflate, br"));
        assert!(!accept_encoding_allows_gzip("gzip;q=0, br"));

        assert_eq!(
            normalize_request_path("/assets/fonts/Inter%20Regular.woff2?v=1"),
            Some("/assets/fonts/Inter Regular.woff2".to_string())
        );
        assert_eq!(normalize_request_path("/../../etc/passwd"), None);
        assert_eq!(normalize_request_path("relative/path"), None);
    }

    #[test]
    fn cli_parser_supports_flags_and_ports() {
        let def = parse_args::<[&str; 0], &str>([]).unwrap();
        assert_eq!(def.port, DEFAULT_PORT);
        assert!(!def.explicit_port);
        assert!(!def.no_browser);

        let custom = parse_args(["--no-browser", "--port", "17399"]).unwrap();
        assert_eq!(custom.port, 17399);
        assert!(custom.explicit_port);
        assert!(custom.no_browser);

        let eq = parse_args(["--port=18080"]).unwrap();
        assert_eq!(eq.port, 18080);
        assert!(eq.explicit_port);

        assert!(parse_args(["--port", "notanumber"]).is_err());
        assert!(parse_args(["--bogus"]).is_err());
    }

    #[test]
    fn http_server_serves_ping_head_identity_and_gzip() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();

        let server = thread::spawn(move || {
            for _ in 0..4 {
                let (stream, _) = listener.accept().unwrap();
                handle_connection(stream, ASSETS).unwrap();
            }
        });

        // 1. Ping endpoint
        assert!(is_boredroom_running(port));

        // 2. HEAD /
        let head_resp = send_raw(port, "HEAD / HTTP/1.1\r\nHost: localhost\r\n\r\n");
        let head_str = String::from_utf8_lossy(&head_resp);
        assert!(head_str.starts_with("HTTP/1.1 200 OK\r\n"));
        assert!(head_str.contains("Content-Type: text/html; charset=utf-8\r\n"));
        assert!(head_str.ends_with("\r\n\r\n"));

        // 3. GET / (uncompressed)
        let plain_resp = send_raw(port, "GET / HTTP/1.1\r\nHost: localhost\r\n\r\n");
        let plain_str = String::from_utf8_lossy(&plain_resp);
        assert!(plain_str.starts_with("HTTP/1.1 200 OK\r\n"));
        assert!(!plain_str.contains("Content-Encoding: gzip"));
        assert!(plain_str.contains("<!DOCTYPE html>"));

        // 4. GET / (gzip)
        let gz_resp = send_raw(
            port,
            "GET / HTTP/1.1\r\nHost: localhost\r\nAccept-Encoding: gzip, br\r\n\r\n",
        );
        let split = gz_resp
            .windows(4)
            .position(|w| w == b"\r\n\r\n")
            .expect("header/body delimiter");
        let headers = String::from_utf8_lossy(&gz_resp[..split]);
        assert!(headers.starts_with("HTTP/1.1 200 OK\r\n"));
        assert!(headers.contains("Content-Encoding: gzip\r\n"));
        let decoded = gunzip_bytes(&gz_resp[split + 4..]).expect("valid gzip body");
        assert!(String::from_utf8_lossy(&decoded).contains("<!DOCTYPE html>"));

        server.join().unwrap();
    }

    fn send_raw(port: u16, req: &str) -> Vec<u8> {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.write_all(req.as_bytes()).unwrap();
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).unwrap();
        buf
    }
}
