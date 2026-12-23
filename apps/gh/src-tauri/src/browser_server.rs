//! Loopback HTTP server for browser delivery of the GH app.
//!
//! Serves the built SolidJS web root and exposes the existing
//! [`crate::browser_backend::dispatch`] command surface over a versioned JSON
//! API. The server binds loopback only, requires a per-run random query token
//! on every API request, and enforces an exact Origin match for the bound
//! loopback address when a browser Origin header is present.

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use axum::extract::{Request, State};
use axum::http::{header, StatusCode, Uri};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use subtle::ConstantTimeEq;
use tower::Service as _;
use tower_http::services::{ServeDir, ServeFile};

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
    if !root.join("index.html").is_file() {
        return Err(format!(
            "web root '{}' does not contain index.html",
            root.display()
        ));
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

/// Builds the full router: authenticated `/api/v1` routes plus static file
/// serving with an SPA fallback to `index.html`. Unknown `/api` paths return a
/// JSON 404 and never receive the SPA fallback.
pub fn build_router(state: ServerState, web_root: PathBuf) -> Router {
    let state = Arc::new(state);
    // Auth applies to known API routes only; unknown API paths return a JSON
    // 404 regardless of the token and never receive the SPA fallback.
    let api = Router::new()
        .route("/version", get(version_handler))
        .route("/invoke", post(invoke_handler))
        .layer(middleware::from_fn_with_state(state.clone(), auth_api))
        .fallback(api_not_found);

    let index = web_root.join("index.html");
    // SPA fallback serves index.html only for extensionless browser routes;
    // missed files (and traversal attempts that decode to file-like paths)
    // get a plain 404 instead of the index page.
    let static_files =
        ServeDir::new(web_root).fallback(tower::service_fn(move |request: Request| {
            let index = index.clone();
            async move {
                if std::path::Path::new(request.uri().path())
                    .extension()
                    .is_some()
                {
                    return Ok(StatusCode::NOT_FOUND.into_response());
                }
                let mut serve = ServeFile::new(index);
                match serve.call(request).await {
                    Ok(response) => Ok(response.map(axum::body::Body::new)),
                    // ServeFile cannot fail to build a response.
                    Err(never) => match never {},
                }
            }
        }));

    Router::new()
        .nest("/api/v1", api)
        .fallback_service(static_files)
        .with_state(state)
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
    ) -> (StatusCode, String, Option<String>) {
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
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        (
            status,
            String::from_utf8_lossy(&bytes).into_owned(),
            content_type,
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

        let (status, body, _) = call(&router, "GET", "/api/v1/version", None, None).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        let parsed: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(parsed["ok"], Value::Bool(false));

        let (status, body, _) = call(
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
        let (status, text, _) = call(&router, "POST", &url, None, Some(body.clone())).await;
        assert_eq!(status, StatusCode::OK);
        let parsed: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(parsed["ok"], Value::Bool(true));

        // Missing and wrong tokens fail, wrong token with valid shape too.
        let (status, _, _) =
            call(&router, "POST", "/api/v1/invoke", None, Some(body.clone())).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        let (status, text, _) = call(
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
        let (status, text, _) = call(&router, "POST", &url, None, Some(body)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let parsed: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(parsed["ok"], Value::Bool(false));
        assert!(parsed["error"]
            .as_str()
            .unwrap()
            .contains("Unknown command"));

        // Malformed JSON is a clean 400, not a panic.
        let (status, text, _) = call(&router, "POST", &url, None, Some("{".to_string())).await;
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
        let (status, _, _) = call(&router, "GET", &url, None, None).await;
        assert_eq!(status, StatusCode::OK);

        let (status, _, _) = call(&router, "GET", &url, Some(&allowed_origin(port)), None).await;
        assert_eq!(status, StatusCode::OK);

        for bad in [
            format!("http://127.0.0.1:{}", port + 1),
            "http://localhost:41321".to_string(),
            "https://127.0.0.1:41321".to_string(),
            "http://evil.example".to_string(),
        ] {
            let (status, body, _) = call(&router, "GET", &url, Some(&bad), None).await;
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

        let (status, body, content_type) = call(&router, "GET", "/", None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains("index"));
        assert_eq!(content_type.as_deref(), Some("text/html"));

        let (_, _, content_type) = call(&router, "GET", "/app.js", None, None).await;
        assert_eq!(content_type.as_deref(), Some("text/javascript"));

        let (_, _, content_type) = call(&router, "GET", "/style.css", None, None).await;
        assert_eq!(content_type.as_deref(), Some("text/css"));

        // Browser route falls back to index.html.
        let (status, body, content_type) =
            call(&router, "GET", "/some/browser/route", None, None).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains("index"));
        assert_eq!(content_type.as_deref(), Some("text/html"));

        std::fs::remove_dir_all(root).ok();
    }

    #[tokio::test]
    async fn unknown_api_paths_get_json_404_not_spa_fallback() {
        let root = web_root(&[("index.html", "<html>index</html>")]);
        let (state, token) = test_state(9);
        let router = build_router(state, root.clone());

        let (status, body, content_type) = call(&router, "GET", "/api/v1/nope", None, None).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert!(!body.contains("index"));
        assert_eq!(content_type.as_deref(), Some("application/json"));

        let (status, body, _) = call(
            &router,
            "GET",
            &format!("/api/v1/unknown?token={token}"),
            None,
            None,
        )
        .await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert!(!body.contains("index"));

        std::fs::remove_dir_all(root).ok();
    }

    #[tokio::test]
    async fn path_traversal_cannot_escape_web_root() {
        let root = web_root(&[("index.html", "<html>index</html>")]);
        let (state, _) = test_state(9);
        let router = build_router(state, root.clone());

        // Raw percent-encoded traversal; ServeDir must reject or contain it.
        let (status, body, _) =
            call(&router, "GET", "/..%2f..%2f..%2fCargo.toml", None, None).await;
        assert_ne!(status, StatusCode::OK);
        assert!(!body.contains("[package]"));

        let (status, body, _) = call(&router, "GET", "/%2e%2e/%2e%2e/Cargo.toml", None, None).await;
        assert_ne!(status, StatusCode::OK);
        assert!(!body.contains("[package]"));

        std::fs::remove_dir_all(root).ok();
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
