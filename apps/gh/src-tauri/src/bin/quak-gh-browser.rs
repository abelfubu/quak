//! `quak-gh-browser`: loopback HTTP server that serves the built GH web root
//! and exposes the existing GH command surface to a normal browser.
//!
//! Startup contract: the server binds before printing exactly one
//! machine-readable JSON line (`{"url","token","port"}`) to stdout, then all
//! diagnostics go to stderr so stdout stays parseable for the launcher.

use std::io::Write;
use std::path::PathBuf;

use quak_gh_lib::browser_server;
use quak_gh_lib::browser_server::SharedDetailCache as DetailCache;

fn main() {
    if let Err(error) = run() {
        eprintln!("quak-gh-browser: {error}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let mut port: u16 = 0;
    let mut web_root: Option<PathBuf> = None;

    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--port" => {
                let value = args.next().ok_or("--port requires a value")?;
                port = value
                    .parse()
                    .map_err(|_| format!("--port must be a number, got '{value}'"))?;
            }
            "--web-root" => {
                web_root = Some(PathBuf::from(
                    args.next().ok_or("--web-root requires a value")?,
                ));
            }
            "--help" | "-h" => {
                eprintln!(
                    "Usage: quak-gh-browser [--port PORT] [--web-root PATH]\n\
                     \n\
                     Serves the GH web root and command API on 127.0.0.1 only.\n\
                     The web root comes from --web-root or {env} and must contain index.html.\n\
                     Default port is 0 (ephemeral). Prints one startup JSON line on stdout.",
                    env = browser_server::WEB_ROOT_ENV
                );
                return Ok(());
            }
            other => return Err(format!("unknown argument '{other}'")),
        }
    }

    let web_root = browser_server::resolve_web_root(web_root)?;
    let token = browser_server::generate_token();
    let cache = DetailCache::default();

    // Bind before printing so the URL in the startup line is immediately usable.
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .map_err(|error| error.to_string())?;
    let listener = runtime
        .block_on(browser_server::bind(port))
        .map_err(|error| format!("failed to bind 127.0.0.1:{port}: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();

    let router = browser_server::build_router(
        browser_server::ServerState::new(token.clone(), port, cache),
        web_root,
    );

    let mut stdout = std::io::stdout().lock();
    writeln!(stdout, "{}", browser_server::startup_line(port, &token))
        .and_then(|()| stdout.flush())
        .map_err(|error| format!("failed to print startup line: {error}"))?;
    drop(stdout);

    eprintln!(
        "quak-gh-browser: serving on http://{}:{port}",
        browser_server::BIND_HOST
    );
    runtime
        .block_on(async move { axum::serve(listener, router).await })
        .map_err(|error| format!("server error: {error}"))?;
    Ok(())
}
