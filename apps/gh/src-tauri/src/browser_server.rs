//! Loopback HTTP server for browser delivery of the GH app.
//!
//! Serves the built SolidJS web root and exposes the existing
//! [`crate::browser_backend::dispatch`] command surface over a versioned JSON
//! API. The server binds loopback only, requires a per-run random query token
//! on every API request, and enforces an exact Origin match for the bound
//! loopback address when a browser Origin header is present.

use std::io::Read as _;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{header, Method, StatusCode, Uri};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use cap_std::ambient_authority;
use cap_std::fs::Dir as RootDir;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use subtle::ConstantTimeEq;

use crate::browser_backend;
use crate::github::DetailCache;

pub use crate::github::DetailCache as SharedDetailCache;

/// Host the browser server is allowed to bind to.
pub const BIND_HOST: &str = "127.0.0.1";
/// Number of cryptographically random bytes behind each API token.
pub const TOKEN_BYTES: usize = 32;
/// Environment variable that provides the web root when no CLI option is set.
pub const WEB_ROOT_ENV: &str = "QUAK_GH_WEB_ROOT";

/// Generates a URL-safe token from 32 cryptographically random bytes.
pub fn generate_token() -> String {
    let mut bytes = [0u8; TOKEN_BYTES];
    getrandom::fill(&mut bytes).expect("CSPRNG failure");
    URL_SAFE_NO_PAD.encode(bytes)
}

/// Builds the single machine-readable startup line. Bound before printing so
/// the URL is immediately usable; the line is the only stdout the launcher
/// parses and it carries the token exactly once.
pub fn startup_line(port: u16, token: &str) -> String {
    let line = serde_json::json!({
        "url": format!("http://{BIND_HOST}:{port}/?token={token}"),
        "token": token,
        "port": port,
    });
    serde_json::to_string(&line).expect("startup line serialization")
}

/// Resolves the web root from the CLI option or [`WEB_ROOT_ENV`].
pub fn resolve_web_root(cli: Option<PathBuf>) -> Result<PathBuf, String> {
    let root = match cli {
        Some(path) => path,
        None => std::env::var_os(WEB_ROOT_ENV)
            .map(PathBuf::from)
            .ok_or_else(|| format!("web root required: pass --web-root or set {WEB_ROOT_ENV}"))?,
    };
    let root = root
        .canonicalize()
        .map_err(|error| format!("web root '{}' is not accessible: {error}", root.display()))?;
    if !root.is_dir() {
        return Err(format!("web root '{}' is not a directory", root.display()));
    }
    let index = root.join("index.html").canonicalize();
    match index {
        Ok(index) if index.is_file() && index.starts_with(&root) => {}
        _ => {
            return Err(format!(
                "web root '{}' does not contain index.html",
                root.display()
            ));
        }
    }
    Ok(root)
}

#[derive(Clone)]
pub struct ServerState {
    token: Arc<str>,
    port: u16,
    cache: Arc<DetailCache>,
}

impl ServerState {
    pub fn new(token: String, port: u16, cache: DetailCache) -> Self {
        Self {
            token: Arc::from(token),
            port,
            cache: Arc::new(cache),
        }
    }
}

/// Builds the full router: authenticated `/api` routes plus static file
/// serving with an SPA fallback to `index.html`. The whole exact `/api`
/// namespace (`/api` and `/api/*`) returns a JSON 404 when unmatched and
/// never receives the SPA fallback; unrelated paths such as `/apiary` are
/// unaffected.
pub fn build_router(state: ServerState, web_root: PathBuf) -> Router {
    let state = Arc::new(state);
    // The auth layer applies to the whole `/api` namespace, including the
    // `/api/v1` fallback and unknown `/api/*` paths: missing/wrong token is a
    // 401 and a mismatched Origin is a 403 before any JSON 404.
    let api_v1 = Router::new()
        .route("/version", get(version_handler))
        .route("/invoke", post(invoke_handler))
        .fallback(api_not_found);
    let api = Router::new()
        .nest("/v1", api_v1)
        .fallback(api_not_found)
        .layer(middleware::from_fn_with_state(state.clone(), auth_api));

    // Open the web root once as a directory capability. Every static file
    // is opened through this handle, and cap-std confines each open to the
    // directory at open time (openat-style resolution beneath the handle,
    // with symlinks resolved per step inside the tree), so a symlink swapped
    // in after startup cannot redirect an open outside the root. This is an
    // opened-handle guarantee, not a canonicalize-then-open pre-check.
    let root_dir = RootDir::open_ambient_dir(&web_root, ambient_authority())
        .ok()
        .map(Arc::new);
    let static_files = tower::service_fn(move |request: Request| {
        let root = root_dir.clone();
        async move { serve_static(root, request).await }
    });

    Router::new()
        .nest("/api", api)
        .fallback_service(static_files)
        .with_state(state)
}

/// Preallocation cap for the in-memory read of a static file; larger files
/// still read correctly, the cap only bounds the initial capacity guess.
const PREALLOC_CAP: u64 = 8 * 1024 * 1024;

/// Result of opening a static target beneath the root capability.
enum StaticLookup {
    /// A file was opened and read; carries the bytes and the path used for
    /// content-type detection.
    File(Vec<u8>, PathBuf),
    /// Nothing exists at the requested path (SPA fallback may apply).
    Missing,
    /// The requested path is a directory without a readable index.html. This
    /// is a hard 404: the SPA fallback must not mask a broken directory.
    DirectoryWithoutIndex,
}

/// Opens the static target for `rel` beneath the root capability. Directory
/// requests serve their `index.html` through a sub-capability that is itself
/// confined beneath the root.
fn read_beneath(root: &RootDir, rel: &Path) -> StaticLookup {
    // `open_dir` only succeeds for directories. The returned sub-capability
    // is still confined beneath the root, so its index.html is too.
    if let Ok(sub) = root.open_dir(rel) {
        return match read_file(&sub, Path::new("index.html")) {
            Some((bytes, mime_path)) => StaticLookup::File(bytes, mime_path),
            None => StaticLookup::DirectoryWithoutIndex,
        };
    }
    match read_file(root, rel) {
        Some((bytes, mime_path)) => StaticLookup::File(bytes, mime_path),
        None => StaticLookup::Missing,
    }
}

/// Opens `path` beneath `dir` and reads it fully into memory. cap-std follows
/// symlinks during the open but guarantees the opened file is inside `dir` at
/// open time, which is what closes the check-then-open race: there is no
/// separate path check that a concurrent modification could invalidate.
fn read_file(dir: &RootDir, path: &Path) -> Option<(Vec<u8>, PathBuf)> {
    let file = dir.open(path).ok()?;
    let metadata = file.metadata().ok()?;
    if !metadata.is_file() {
        return None;
    }
    let mut bytes = Vec::with_capacity(metadata.len().min(PREALLOC_CAP) as usize);
    let mut file = file;
    file.read_to_end(&mut bytes).ok()?;
    Some((bytes, path.to_path_buf()))
}

/// Serves a static file opened beneath the root capability. There is no
/// canonicalize/check step before the open: containment is guaranteed by the
/// capability open itself. Symlinks that escape the root fail the open and
/// get a plain 404, as do missed file-like paths; extensionless browser
/// routes get the SPA `index.html` fallback, opened the same safe way.
async fn serve_static(
    root: Option<Arc<RootDir>>,
    request: Request,
) -> Result<Response, std::convert::Infallible> {
    let Some(root) = root else {
        return Ok(StatusCode::NOT_FOUND.into_response());
    };
    let decoded = percent_decode_path(request.uri().path());
    let mut rel = PathBuf::new();
    for segment in decoded.split('/') {
        match segment {
            "" | "." => continue,
            // `..` is rejected outright; cap-std would also confine it, but
            // explicit rejection keeps traversal attempts cheap and obvious.
            ".." => return Ok(StatusCode::NOT_FOUND.into_response()),
            segment => rel.push(segment),
        }
    }
    let head_only = request.method() == Method::HEAD;
    let serve_method = matches!(request.method(), &Method::GET | &Method::HEAD);

    let found = tokio::task::spawn_blocking({
        let root = root.clone();
        let rel = rel.clone();
        move || read_beneath(&root, &rel)
    })
    .await
    // A join failure means the blocking task panicked or was cancelled; treat
    // it as an unreadable target rather than leaking an internal error.
    .unwrap_or(StaticLookup::Missing);

    let (bytes, mime_path) = match found {
        StaticLookup::File(bytes, mime_path) if serve_method => (bytes, mime_path),
        StaticLookup::File(_, _) => return Ok(StatusCode::METHOD_NOT_ALLOWED.into_response()),
        // A directory without an index is a plain 404 for every method; it
        // must not fall through to the SPA fallback.
        StaticLookup::DirectoryWithoutIndex => return Ok(StatusCode::NOT_FOUND.into_response()),
        StaticLookup::Missing => {
            // SPA fallback serves index.html only for extensionless browser
            // routes; missed files get a plain 404 instead of the index page.
            if Path::new(&decoded).extension().is_some() {
                return Ok(StatusCode::NOT_FOUND.into_response());
            }
            // The fallback index is opened through the same capability, so a
            // symlink swapped in after startup cannot escape the root.
            let index =
                tokio::task::spawn_blocking(move || read_file(&root, Path::new("index.html")))
                    .await
                    .unwrap_or(None);
            match index {
                Some((bytes, mime_path)) if serve_method => (bytes, mime_path),
                Some((_, _)) => return Ok(StatusCode::METHOD_NOT_ALLOWED.into_response()),
                None => return Ok(StatusCode::NOT_FOUND.into_response()),
            }
        }
    };

    Ok(file_response(&bytes, &mime_path, head_only))
}

/// Builds the response for an already-open, already-read static file. HEAD
/// returns the same headers with an empty body.
fn file_response(bytes: &[u8], mime_path: &Path, head_only: bool) -> Response {
    let mime = mime_guess::from_path(mime_path).first_or_octet_stream();
    let body = if head_only {
        Body::empty()
    } else {
        Body::from(bytes.to_vec())
    };
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime.as_ref())
        .header(header::CONTENT_LENGTH, bytes.len().to_string())
        .body(body)
        .expect("static response is always buildable")
}

/// Percent-decodes a raw URI path into a filesystem-style path string.
fn percent_decode_path(path: &str) -> String {
    let mut out = Vec::with_capacity(path.len());
    let bytes = path.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(hex) = u8::from_str_radix(hex_str, 16) {
                    out.push(hex);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[derive(Debug, Serialize)]
struct SuccessEnvelope {
    ok: bool,
    result: Value,
}

#[derive(Debug, Serialize)]
struct ErrorEnvelope {
    ok: bool,
    error: String,
}

fn error_json(status: StatusCode, message: impl Into<String>) -> Response {
    (
        status,
        Json(ErrorEnvelope {
            ok: false,
            error: message.into(),
        }),
    )
        .into_response()
}

#[derive(Debug, Deserialize)]
pub struct InvokeRequest {
    pub command: String,
    #[serde(default)]
    pub args: Value,
}

async fn version_handler(State(state): State<Arc<ServerState>>) -> Response {
    let result =
        match browser_backend::dispatch("plugin:app|version", Value::Null, &state.cache).await {
            Ok(value) => value,
            Err(error) => return error_json(StatusCode::INTERNAL_SERVER_ERROR, error),
        };
    Json(SuccessEnvelope { ok: true, result }).into_response()
}

async fn invoke_handler(
    State(state): State<Arc<ServerState>>,
    body: Result<Json<InvokeRequest>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let Json(request) = match body {
        Ok(parsed) => parsed,
        Err(rejection) => {
            return error_json(
                StatusCode::BAD_REQUEST,
                format!("invalid request body: {rejection}"),
            );
        }
    };
    match browser_backend::dispatch(&request.command, request.args, &state.cache).await {
        Ok(result) => Json(SuccessEnvelope { ok: true, result }).into_response(),
        Err(error) => error_json(StatusCode::BAD_REQUEST, error),
    }
}

async fn api_not_found(uri: Uri) -> Response {
    error_json(
        StatusCode::NOT_FOUND,
        format!("unknown API path '{}'", uri.path()),
    )
}

/// Authenticates every API request: requires the correct query token with a
/// constant-time comparison, and when an Origin header is present requires the
/// exact loopback origin for the bound address/port.
async fn auth_api(State(state): State<Arc<ServerState>>, request: Request, next: Next) -> Response {
    let query = request.uri().query().unwrap_or("");
    let provided = query_token(query);
    match provided {
        None => return error_json(StatusCode::UNAUTHORIZED, "missing token"),
        Some(token) => {
            // Constant-time comparison; `ct_eq` on unequal lengths yields
            // Choice(0) without an early-exit prefix leak.
            let expected = state.token.as_bytes();
            let provided = token.as_bytes();
            let equal: bool = expected.ct_eq(provided).into();
            if !equal || expected.len() != provided.len() {
                return error_json(StatusCode::UNAUTHORIZED, "invalid token");
            }
        }
    }

    if let Some(origin) = request.headers().get(header::ORIGIN) {
        let expected = format!("http://{BIND_HOST}:{}", state.port);
        let origin = origin.to_str().unwrap_or("");
        if !origin.eq_ignore_ascii_case(&expected) {
            return error_json(
                StatusCode::FORBIDDEN,
                format!("origin '{origin}' is not allowed"),
            );
        }
    }

    next.run(request).await
}

/// Extracts the `token` value from a URL query string without allocating.
fn query_token(query: &str) -> Option<String> {
    for pair in query.split('&') {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        if key == "token" {
            return Some(percent_decode(value));
        }
    }
    None
}

fn percent_decode(value: &str) -> String {
    let mut out = Vec::with_capacity(value.len());
    let bytes = value.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = u8::from_str_radix(&value[i + 1..i + 3], 16) {
                out.push(hex);
                i += 3;
                continue;
            }
        }
        out.push(if bytes[i] == b'+' { b' ' } else { bytes[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Formats the one allowed loopback origin for a bound port.
pub fn allowed_origin(port: u16) -> String {
    format!("http://{BIND_HOST}:{port}")
}

/// Binds a loopback listener. Returns the bound socket (port resolved).
pub async fn bind(port: u16) -> std::io::Result<tokio::net::TcpListener> {
    let addr: SocketAddr = format!("{BIND_HOST}:{port}").parse().unwrap();
    tokio::net::TcpListener::bind(addr).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use tower::ServiceExt;

    fn test_state(port: u16) -> (ServerState, String) {
        let token = generate_token();
        (
            ServerState::new(token.clone(), port, DetailCache::default()),
            token,
        )
    }

    fn web_root(files: &[(&str, &str)]) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "quak-gh-web-{}-{}",
            std::process::id(),
            generate_token()
        ));
        std::fs::create_dir_all(&root).unwrap();
        for (name, content) in files {
            std::fs::write(root.join(name), content).unwrap();
        }
        root
    }

    async fn call(
        router: &Router,
        method: &str,
        path: &str,
        origin: Option<&str>,
        body: Option<String>,
    ) -> (StatusCode, String, Option<String>, Option<String>) {
        let mut builder = Request::builder()
            .method(method)
            .uri(path)
            .header(header::HOST, "127.0.0.1");
        if let Some(origin) = origin {
            builder = builder.header(header::ORIGIN, origin);
        }
        let request = if let Some(body) = body {
            builder
                .header(header::CONTENT_TYPE, "application/json")
                .body(axum::body::Body::from(body))
        } else {
            builder.body(axum::body::Body::empty())
        }
        .unwrap();
        let response = router.clone().oneshot(request).await.unwrap();
        let status = response.status();
        let content_type = response
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .map(str::to_string);
        let content_length = response
            .headers()
            .get(header::CONTENT_LENGTH)
            .and_then(|value| value.to_str().ok())
            .map(str::to_string);
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        (
            status,
            String::from_utf8_lossy(&bytes).into_owned(),
            content_type,
            content_length,
        )
    }

    #[test]
    fn token_is_32_url_safe_random_bytes() {
        let token = generate_token();
        let decoded = URL_SAFE_NO_PAD.decode(&token).unwrap();
        assert_eq!(decoded.len(), TOKEN_BYTES);
        assert!(token
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
        assert_ne!(generate_token(), token);
    }

    #[test]
    fn startup_line_is_single_json_object_with_url_and_token() {
        let token = generate_token();
        let line = startup_line(43210, &token);
        assert!(!line.contains('\n'));
        let parsed: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(parsed["token"], Value::String(token.clone()));
        assert_eq!(
            parsed["url"],
            Value::String(format!("http://{BIND_HOST}:43210/?token={token}"))
        );
        assert_eq!(parsed["port"], Value::from(43210u16));
    }

    #[test]
    fn resolve_web_root_uses_cli_then_env_and_validates() {
        static ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
        struct EnvGuard(Option<std::ffi::OsString>);
        impl Drop for EnvGuard {
            fn drop(&mut self) {
                match self.0.take() {
                    Some(prev) => std::env::set_var(WEB_ROOT_ENV, prev),
                    None => std::env::remove_var(WEB_ROOT_ENV),
                }
            }
        }
        let _env_guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let _var_guard = EnvGuard(std::env::var_os(WEB_ROOT_ENV));

        let root = web_root(&[("index.html", "<html></html>")]);
        let canonical = root.canonicalize().unwrap();

        // CLI option wins.
        assert_eq!(resolve_web_root(Some(root.clone())).unwrap(), canonical);

        // Env var is used when no CLI option is present.
        std::env::set_var(WEB_ROOT_ENV, &root);
        assert_eq!(resolve_web_root(None).unwrap(), canonical);

        // Missing configuration and invalid roots are explicit errors.
        std::env::remove_var(WEB_ROOT_ENV);
        assert!(resolve_web_root(None)
            .unwrap_err()
            .contains("web root required"));
        let no_index = web_root(&[]);
        assert!(resolve_web_root(Some(no_index.clone()))
            .unwrap_err()
            .contains("does not contain index.html"));
        assert!(resolve_web_root(Some(no_index.join("missing")))
            .unwrap_err()
            .contains("is not accessible"));

        std::fs::remove_dir_all(root).ok();
        std::fs::remove_dir_all(no_index).ok();
    }

    #[test]
    fn query_token_decodes_percent_and_plus() {
        assert_eq!(query_token("token=abc%2Dxyz"), Some("abc-xyz".to_string()));
        assert_eq!(query_token("token=a+b"), Some("a b".to_string()));
        assert_eq!(query_token("other=1&token=t"), Some("t".to_string()));
        assert_eq!(query_token("other=1"), None);
        assert_eq!(query_token(""), None);
    }

    #[tokio::test]
    async fn version_requires_token_and_returns_envelope() {
        let (state, token) = test_state(9);
        let router = build_router(state, web_root(&[("index.html", "<html></html>")]));

        let (status, body, _, _) = call(&router, "GET", "/api/v1/version", None, None).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        let parsed: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(parsed["ok"], Value::Bool(false));

        let (status, body, _, _) = call(
            &router,
            "GET",
            &format!("/api/v1/version?token={token}"),
            None,
            None,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let parsed: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(parsed["ok"], Value::Bool(true));
        assert_eq!(
            parsed["result"],
            Value::String(env!("CARGO_PKG_VERSION").into())
        );
    }

    #[tokio::test]
    async fn invoke_authenticates_and_reports_dispatch_errors() {
        let (state, token) = test_state(9);
        let router = build_router(state, web_root(&[("index.html", "<html></html>")]));
        let url = format!("/api/v1/invoke?token={token}");

        let body = serde_json::json!({ "command": "plugin:app|version", "args": null }).to_string();
        let (status, text, _, _) = call(&router, "POST", &url, None, Some(body.clone())).await;
        assert_eq!(status, StatusCode::OK);
        let parsed: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(parsed["ok"], Value::Bool(true));

        // Missing and wrong tokens fail, wrong token with valid shape too.
        let (status, _, _, _) =
            call(&router, "POST", "/api/v1/invoke", None, Some(body.clone())).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        let (status, text, _, _) = call(
            &router,
            "POST",
            "/api/v1/invoke?token=wrongtoken",
            None,
            Some(body.clone()),
        )
        .await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        let parsed: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(parsed["ok"], Value::Bool(false));

        // Unknown command keeps the dispatcher error shape.
        let body =
            serde_json::json!({ "command": "search_prs; DROP TABLE", "args": null }).to_string();
        let (status, text, _, _) = call(&router, "POST", &url, None, Some(body)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let parsed: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(parsed["ok"], Value::Bool(false));
        assert!(parsed["error"]
            .as_str()
            .unwrap()
            .contains("Unknown command"));

        // Malformed JSON is a clean 400, not a panic.
        let (status, text, _, _) = call(&router, "POST", &url, None, Some("{".to_string())).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let parsed: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(parsed["ok"], Value::Bool(false));
    }

    #[tokio::test]
    async fn origin_must_match_loopback_origin_when_present() {
        let port = 41_321;
        let (state, token) = test_state(port);
        let router = build_router(state, web_root(&[("index.html", "<html></html>")]));
        let url = format!("/api/v1/version?token={token}");

        // Missing Origin is allowed for local non-browser clients.
        let (status, _, _, _) = call(&router, "GET", &url, None, None).await;
        assert_eq!(status, StatusCode::OK);

        let (status, _, _, _) = call(&router, "GET", &url, Some(&allowed_origin(port)), None).await;
        assert_eq!(status, StatusCode::OK);

        for bad in [
            format!("http://127.0.0.1:{}", port + 1),
            "http://localhost:41321".to_string(),
            "https://127.0.0.1:41321".to_string(),
            "http://evil.example".to_string(),
        ] {
            let (status, body, _, _) = call(&router, "GET", &url, Some(&bad), None).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "origin {bad}");
            let parsed: Value = serde_json::from_str(&body).unwrap();
            assert_eq!(parsed["ok"], Value::Bool(false));
        }
    }

    #[tokio::test]
    async fn static_serves_content_types_and_spa_fallback() {
        let root = web_root(&[
            ("index.html", "<html>index</html>"),
            ("app.js", "console.log(1)"),
            ("style.css", "body{}"),
        ]);
        let (state, _) = test_state(9);
        let router = build_router(state, root.clone());

        let (status, body, content_type, _) = call(&router, "GET", "/", None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains("index"));
        assert_eq!(content_type.as_deref(), Some("text/html"));

        let (_, _, content_type, _) = call(&router, "GET", "/app.js", None, None).await;
        assert_eq!(content_type.as_deref(), Some("text/javascript"));

        let (_, _, content_type, _) = call(&router, "GET", "/style.css", None, None).await;
        assert_eq!(content_type.as_deref(), Some("text/css"));

        // Browser route falls back to index.html.
        let (status, body, content_type, _) =
            call(&router, "GET", "/some/browser/route", None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains("index"));
        assert_eq!(content_type.as_deref(), Some("text/html"));

        std::fs::remove_dir_all(root).ok();
    }

    #[tokio::test]
    async fn api_namespace_is_authenticated_and_never_falls_back_to_spa() {
        let root = web_root(&[("index.html", "<html>index</html>")]);
        let port = 41_322;
        let (state, token) = test_state(port);
        let router = build_router(state, root.clone());

        for path in ["/api", "/api/v1/nope", "/api/v2/foo"] {
            // Missing token is a 401 on every API path, including unknown ones.
            let (status, body, _, _) = call(&router, "GET", path, None, None).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED, "path {path}");
            let parsed: Value = serde_json::from_str(&body).unwrap();
            assert_eq!(parsed["ok"], Value::Bool(false));

            // Wrong token is also a 401.
            let (status, body, _, _) =
                call(&router, "GET", &format!("{path}?token=wrong"), None, None).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED, "path {path}");
            let parsed: Value = serde_json::from_str(&body).unwrap();
            assert_eq!(parsed["ok"], Value::Bool(false));

            // Valid token plus a mismatched Origin is a 403.
            let (status, _, _, _) = call(
                &router,
                "GET",
                &format!("{path}?token={token}"),
                Some("http://evil.example"),
                None,
            )
            .await;
            assert_eq!(status, StatusCode::FORBIDDEN, "path {path}");

            // Valid token gets a JSON 404 that never contains the SPA index.
            let (status, body, content_type, _) = call(
                &router,
                "GET",
                &format!("{path}?token={token}"),
                Some(&allowed_origin(port)),
                None,
            )
            .await;
            assert_eq!(status, StatusCode::NOT_FOUND, "path {path}");
            assert!(!body.contains("index"), "path {path}");
            assert_eq!(
                content_type.as_deref(),
                Some("application/json"),
                "path {path}"
            );
        }

        // Unrelated paths such as /apiary keep the SPA fallback behavior.
        let (status, body, _, _) = call(&router, "GET", "/apiary", None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains("index"));

        std::fs::remove_dir_all(root).ok();
    }

    #[tokio::test]
    async fn path_traversal_cannot_escape_web_root() {
        let root = web_root(&[("index.html", "<html>index</html>")]);
        let (state, _) = test_state(9);
        let router = build_router(state, root.clone());

        // Raw percent-encoded traversal; the resolver must reject or contain it.
        let (status, body, _, _) =
            call(&router, "GET", "/..%2f..%2f..%2fCargo.toml", None, None).await;
        assert_ne!(status, StatusCode::OK);
        assert!(!body.contains("[package]"));

        let (status, body, _, _) =
            call(&router, "GET", "/%2e%2e/%2e%2e/Cargo.toml", None, None).await;
        assert_ne!(status, StatusCode::OK);
        assert!(!body.contains("[package]"));

        std::fs::remove_dir_all(root).ok();
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn symlinks_cannot_escape_web_root() {
        use std::os::unix::fs::symlink;

        // Layout:
        //   outside/secret.txt       (outside the web root)
        //   outside/inner/secret.txt (outside, reached through a symlinked dir)
        //   root/index.html
        //   root/leak.txt  -> outside/secret.txt
        //   root/leakdir   -> outside/inner
        let base = std::env::temp_dir().join(format!(
            "quak-gh-symlink-{}-{}",
            std::process::id(),
            generate_token()
        ));
        let root = base.join("root");
        let outside = base.join("outside");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::create_dir_all(outside.join("inner")).unwrap();
        std::fs::write(root.join("index.html"), "<html>index</html>").unwrap();
        std::fs::write(outside.join("secret.txt"), "TOP SECRET OUTSIDE").unwrap();
        std::fs::write(outside.join("inner").join("secret.txt"), "TOP SECRET INNER").unwrap();
        symlink(outside.join("secret.txt"), root.join("leak.txt")).unwrap();
        symlink(outside.join("inner"), root.join("leakdir")).unwrap();

        let (state, _) = test_state(9);
        let router = build_router(state, root.clone());

        for path in [
            "/leak.txt",
            "/leakdir/secret.txt",
            "/leakdir/../secret.txt",
            "/%6ceak.txt",
        ] {
            let (status, body, _, _) = call(&router, "GET", path, None, None).await;
            assert_eq!(status, StatusCode::NOT_FOUND, "path {path}");
            assert!(!body.contains("TOP SECRET"), "path {path}");
        }

        // A relative symlink that stays inside the root keeps working: the
        // capability open follows it and still guarantees containment.
        std::fs::write(root.join("asset.txt"), "visible asset").unwrap();
        symlink("asset.txt", root.join("asset-link.txt")).unwrap();
        let (status, body, _, _) = call(&router, "GET", "/asset-link.txt", None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains("visible asset"));

        // An absolute symlink is rejected even when its target is inside the
        // root: cap-std cannot guarantee containment for absolute targets, so
        // the open fails closed with a 404 instead of serving the file.
        symlink(
            root.join("asset.txt").canonicalize().unwrap(),
            root.join("abs-link.txt"),
        )
        .unwrap();
        let (status, body, _, _) = call(&router, "GET", "/abs-link.txt", None, None).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert!(!body.contains("visible asset"));

        std::fs::remove_dir_all(base).ok();
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn spa_fallback_index_symlink_cannot_escape_web_root() {
        use std::os::unix::fs::symlink;

        // Layout: root/index.html is a symlink to a secret outside the root.
        let base = std::env::temp_dir().join(format!(
            "quak-gh-index-link-{}-{}",
            std::process::id(),
            generate_token()
        ));
        let root = base.join("root");
        let outside = base.join("outside");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("secret.txt"), "TOP SECRET INDEX TARGET").unwrap();
        symlink(outside.join("secret.txt"), root.join("index.html")).unwrap();

        // Startup validation rejects the outside index symlink outright.
        let err = resolve_web_root(Some(root.clone())).unwrap_err();
        assert!(
            err.contains("does not contain index.html"),
            "unexpected error: {err}"
        );

        // Even when a router is built anyway, neither a directory request nor
        // a missing extensionless SPA route may serve the outside target.
        let (state, _) = test_state(9);
        let router = build_router(state, root.clone());
        for path in ["/", "/some/browser/route", "/%2e%2e/missing"] {
            let (status, body, _, _) = call(&router, "GET", path, None, None).await;
            assert_eq!(status, StatusCode::NOT_FOUND, "path {path}");
            assert!(!body.contains("TOP SECRET"), "path {path}");
        }

        // Swap-after-startup: a router built with a valid in-root index must
        // not start serving the outside target if the symlink is replaced.
        std::fs::remove_file(root.join("index.html")).unwrap();
        std::fs::write(root.join("index.html"), "<html>legit</html>").unwrap();
        let (state, _) = test_state(9);
        let router = build_router(state, root.clone());
        let (status, body, _, _) = call(&router, "GET", "/browser/route", None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains("legit"));
        symlink_force(outside.join("secret.txt"), root.join("index.html"));
        let (status, body, _, _) = call(&router, "GET", "/other/route", None, None).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert!(!body.contains("TOP SECRET"));

        std::fs::remove_dir_all(base).ok();
    }

    #[tokio::test]
    async fn head_returns_headers_without_body() {
        let root = web_root(&[
            ("index.html", "<html>index</html>"),
            ("app.js", "console.log(1)"),
        ]);
        let (state, _) = test_state(9);
        let router = build_router(state, root.clone());

        // HEAD on a real file: same status, content type, and content length
        // as GET, but an empty body.
        let (get_status, _, get_type, get_len) = call(&router, "GET", "/app.js", None, None).await;
        assert_eq!(get_status, StatusCode::OK);
        assert_eq!(get_type.as_deref(), Some("text/javascript"));
        let (status, body, content_type, content_length) =
            call(&router, "HEAD", "/app.js", None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.is_empty());
        assert_eq!(content_type, get_type);
        assert_eq!(content_length, get_len);
        assert_eq!(content_length.as_deref(), Some("14"));

        // HEAD on the SPA fallback also returns headers with an empty body.
        let (status, body, content_type, content_length) =
            call(&router, "HEAD", "/browser/route", None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(content_type.as_deref(), Some("text/html"));
        assert_eq!(content_length.as_deref(), Some("18"));
        assert!(body.is_empty());

        std::fs::remove_dir_all(root).ok();
    }

    #[tokio::test]
    async fn non_get_head_methods_on_existing_static_file_are_rejected() {
        let root = web_root(&[
            ("index.html", "<html>index</html>"),
            ("app.js", "console.log(1)"),
        ]);
        let (state, _) = test_state(9);
        let router = build_router(state, root.clone());

        for method in ["POST", "PUT", "DELETE"] {
            let (status, _, _, _) = call(&router, method, "/app.js", None, None).await;
            assert_eq!(status, StatusCode::METHOD_NOT_ALLOWED, "method {method}");
        }
        // Missing paths still get a plain 404 regardless of the method.
        let (status, _, _, _) = call(&router, "POST", "/missing.js", None, None).await;
        assert_eq!(status, StatusCode::NOT_FOUND);

        std::fs::remove_dir_all(root).ok();
    }

    /// Deterministic swap-race test: a router built while the web root is
    /// valid must not serve an outside target when an in-root file or a
    /// directory index is replaced with an escaping symlink after startup.
    /// With the capability-based open this holds by construction; the test
    /// pins the behavior against regressions to a check-then-open flow.
    #[cfg(unix)]
    #[tokio::test]
    async fn swapped_in_symlinks_after_startup_cannot_serve_outside_targets() {
        use std::os::unix::fs::symlink;

        let base = std::env::temp_dir().join(format!(
            "quak-gh-swap-{}-{}",
            std::process::id(),
            generate_token()
        ));
        let root = base.join("root");
        let outside = base.join("outside");
        std::fs::create_dir_all(root.join("sub")).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(root.join("index.html"), "<html>legit</html>").unwrap();
        std::fs::write(root.join("asset.txt"), "visible asset").unwrap();
        std::fs::write(
            root.join("sub").join("index.html"),
            "<html>sub index</html>",
        )
        .unwrap();
        std::fs::write(outside.join("secret.txt"), "TOP SECRET SWAPPED").unwrap();

        let (state, _) = test_state(9);
        let router = build_router(state, root.clone());

        // Baseline: everything serves normally before the swap.
        for path in ["/asset.txt", "/sub", "/"] {
            let (status, _, _, _) = call(&router, "GET", path, None, None).await;
            assert_eq!(status, StatusCode::OK, "path {path}");
        }

        // Swap 1: a served file becomes a symlink to an outside secret.
        std::fs::remove_file(root.join("asset.txt")).unwrap();
        symlink(outside.join("secret.txt"), root.join("asset.txt")).unwrap();
        // Swap 2: a directory index becomes a symlink to an outside secret.
        std::fs::remove_file(root.join("sub").join("index.html")).unwrap();
        symlink(
            outside.join("secret.txt"),
            root.join("sub").join("index.html"),
        )
        .unwrap();

        for path in ["/asset.txt", "/sub", "/sub/index.html"] {
            let (status, body, _, _) = call(&router, "GET", path, None, None).await;
            assert_eq!(status, StatusCode::NOT_FOUND, "path {path}");
            assert!(!body.contains("TOP SECRET"), "path {path}");
        }

        // The untouched index and the extensionless SPA fallback still work.
        let (status, body, _, _) = call(&router, "GET", "/", None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains("legit"));
        let (status, body, _, _) = call(&router, "GET", "/other/route", None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains("legit"));

        std::fs::remove_dir_all(base).ok();
    }

    #[cfg(unix)]
    fn symlink_force(target: PathBuf, link: PathBuf) {
        std::fs::remove_file(&link).ok();
        std::os::unix::fs::symlink(target, link).unwrap();
    }

    #[tokio::test]
    async fn binds_real_loopback_and_serves_requests() {
        let listener = bind(0).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let token = generate_token();
        let root = web_root(&[("index.html", "<html>real</html>")]);
        let router = build_router(
            ServerState::new(token.clone(), port, DetailCache::default()),
            root.clone(),
        );
        tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });

        // Minimal raw HTTP/1.1 client over the real socket.
        let request = format!(
            "GET /api/v1/version?token={token} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
        );
        let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
            .await
            .unwrap();
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut response = Vec::new();
        stream.read_to_end(&mut response).await.unwrap();
        let response = String::from_utf8_lossy(&response);
        assert!(response.starts_with("HTTP/1.1 200"));
        let body = response.split("\r\n\r\n").nth(1).unwrap();
        let parsed: Value = serde_json::from_str(body).unwrap();
        assert_eq!(parsed["ok"], Value::Bool(true));

        // Static over the real socket.
        let request =
            format!("GET / HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
        let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
            .await
            .unwrap();
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut response = Vec::new();
        stream.read_to_end(&mut response).await.unwrap();
        let response = String::from_utf8_lossy(&response);
        assert!(response.starts_with("HTTP/1.1 200"));
        assert!(response.contains("real"));

        std::fs::remove_dir_all(root).ok();
    }
}
