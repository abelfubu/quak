//! YAML connection config loader.
//!
//! Reads `$HOME/.config/quak/db.yml` into `Vec<ConnectionConfig>`.
//! The YAML file uses snake_case keys (`ssl_mode`, `read_only`, `env_tag`);
//! the serde `camelCase` on `ConnectionConfig` only applies to the IPC
//! boundary, so the file shape is modeled by a private struct and mapped.
//!
//! Every string field supports `${ENV_VAR}` expansion (embedded anywhere in
//! the string). Expansion errors name the connection id and the variable,
//! never the variable's value — values may be secrets.

#[cfg(test)]
use std::path::Path;
use std::path::PathBuf;

use serde::Serialize;

use crate::db::{ConnectionConfig, DatabaseEngine, SslMode};

/// Result of loading the YAML config file.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedConfig {
    pub path: String,
    pub connections: Vec<ConnectionConfig>,
}

/// Current suite config path.
pub fn default_config_path() -> Result<PathBuf, String> {
    crate::suite_config::db_path()
}

/// Load connections from the suite store.
pub fn load_connection_config() -> Result<LoadedConfig, String> {
    crate::suite_config::load_db_config()
}

#[cfg(test)]
pub(crate) fn load_from_path(path: &Path) -> Result<LoadedConfig, String> {
    let path_str = path.display().to_string();
    let raw = match std::fs::read_to_string(path) {
        Ok(raw) => raw,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Ok(LoadedConfig {
                path: path_str,
                connections: Vec::new(),
            });
        }
        Err(e) => return Err(format!("cannot read config file {path_str}: {e}")),
    };

    let file: YamlConfig = serde_yaml::from_str::<Option<YamlConfig>>(&raw)
        .map_err(|e| format!("malformed config file {path_str}: {e}"))?
        .unwrap_or(YamlConfig {
            connections: Vec::new(),
        });

    let connections = file
        .connections
        .into_iter()
        .map(YamlConnection::expand)
        .collect::<Result<Vec<_>, _>>()?;

    Ok(LoadedConfig {
        path: path_str,
        connections,
    })
}

#[cfg(test)]
#[derive(Debug, serde::Deserialize)]
struct YamlConfig {
    #[serde(default)]
    connections: Vec<YamlConnection>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub(crate) struct YamlConnection {
    id: String,
    #[serde(default)]
    engine: DatabaseEngine,
    name: String,
    host: String,
    database: String,
    username: String,
    #[serde(default = "default_port")]
    port: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    password: Option<String>,
    #[serde(default = "default_ssl_mode")]
    ssl_mode: SslMode,
    #[serde(default)]
    read_only: bool,
    env_tag: Option<String>,
    /// Preserve fields introduced by newer suite versions.
    #[serde(flatten)]
    extra: serde_yaml::Mapping,
}

fn default_port() -> u16 {
    5432
}

fn default_ssl_mode() -> SslMode {
    SslMode::Prefer
}

impl YamlConnection {
    pub(crate) fn from_config(config: &ConnectionConfig) -> Self {
        Self {
            id: config.id.clone(),
            engine: config.engine,
            name: config.name.clone(),
            host: config.host.clone(),
            database: config.database.clone(),
            username: config.username.clone(),
            port: config.port,
            password: config.password.clone(),
            ssl_mode: config.ssl_mode,
            read_only: config.read_only,
            env_tag: config.env_tag.clone(),
            extra: serde_yaml::Mapping::new(),
        }
    }

    pub(crate) fn update_from_config(&mut self, config: &ConnectionConfig) {
        let extra = self.extra.clone();
        let existing_password = self.password.clone();
        *self = Self::from_config(config);
        self.extra = extra;
        if let Some(existing) = existing_password.filter(|value| value.contains("${")) {
            let keep_placeholder = match &config.password {
                None => true,
                Some(value) if value.is_empty() => true,
                Some(value) => expand_env_with(&existing, |name| std::env::var(name).ok())
                    .is_ok_and(|expanded| expanded == *value),
            };
            if keep_placeholder {
                self.password = Some(existing);
            }
        }
    }

    pub(crate) fn id(&self) -> &str {
        &self.id
    }

    pub(crate) fn expand(self) -> Result<ConnectionConfig, String> {
        self.expand_with(|name| std::env::var(name).ok())
    }

    fn expand_with<F>(self, lookup: F) -> Result<ConnectionConfig, String>
    where
        F: Fn(&str) -> Option<String>,
    {
        // Expand id first so errors in other fields can name it.
        let id = expand_env_with(&self.id, &lookup)
            .map_err(|e| format!("connection '{}': {e}", self.id))?;
        let id_for_err = id.clone();
        let field = move |value: &str, field_name: &str| {
            expand_env_with(value, &lookup)
                .map_err(|e| format!("connection '{id_for_err}' field '{field_name}': {e}"))
        };
        let opt_field =
            |value: Option<&str>, field_name: &str| value.map(|v| field(v, field_name)).transpose();

        Ok(ConnectionConfig {
            id,
            engine: self.engine,
            name: field(&self.name, "name")?,
            host: field(&self.host, "host")?,
            port: self.port,
            database: field(&self.database, "database")?,
            username: field(&self.username, "username")?,
            password: opt_field(self.password.as_deref(), "password")?,
            ssl_mode: self.ssl_mode,
            read_only: self.read_only,
            env_tag: opt_field(self.env_tag.as_deref(), "env_tag")?,
        })
    }
}

/// Pure `${VAR}` expansion so tests can inject a lookup instead of mutating
/// process env (unsafe in edition 2024). Missing variables are an error that
/// names the variable but never any value.
pub(crate) fn expand_env_with<F>(input: &str, lookup: F) -> Result<String, String>
where
    F: Fn(&str) -> Option<String>,
{
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find("${") {
        out.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        let end = after
            .find('}')
            .ok_or_else(|| "unterminated environment variable placeholder".to_string())?;
        let name = &after[..end];
        if name.is_empty() || !is_valid_var_name(name) {
            return Err(format!("invalid environment variable name '{name}'"));
        }
        let value =
            lookup(name).ok_or_else(|| format!("environment variable '{name}' is not set"))?;
        out.push_str(&value);
        rest = &after[end + 1..];
    }
    out.push_str(rest);
    Ok(out)
}

fn is_valid_var_name(name: &str) -> bool {
    let mut chars = name.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() || c == '_' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

#[cfg(test)]
mod tests {
    use super::*;

    // --- pure expansion helper ---

    fn lookup(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: std::collections::HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        move |name| map.get(name).cloned()
    }

    #[test]
    fn expands_whole_value() {
        let get = lookup(&[("PGHOST", "db.internal")]);
        assert_eq!(expand_env_with("${PGHOST}", get).unwrap(), "db.internal");
    }

    #[test]
    fn expands_embedded_occurrences() {
        let get = lookup(&[("USER", "ada"), ("HOST", "example.com")]);
        assert_eq!(
            expand_env_with("postgres://${USER}@${HOST}:5432/app", get).unwrap(),
            "postgres://ada@example.com:5432/app"
        );
    }

    #[test]
    fn expands_repeated_var() {
        let get = lookup(&[("X", "y")]);
        assert_eq!(expand_env_with("${X}-${X}", get).unwrap(), "y-y");
    }

    #[test]
    fn no_placeholders_passthrough() {
        assert_eq!(
            expand_env_with("plain text $HOME 100%", lookup(&[])).unwrap(),
            "plain text $HOME 100%"
        );
        assert_eq!(expand_env_with("", lookup(&[])).unwrap(), "");
    }

    #[test]
    fn missing_var_errors_with_name_only() {
        let get = lookup(&[]);
        let err = expand_env_with("pw=${MISSING_SECRET}", get).unwrap_err();
        assert!(err.contains("MISSING_SECRET"), "err: {err}");
        assert!(err.contains("not set"), "err: {err}");
    }

    #[test]
    fn unterminated_placeholder_errors() {
        let get = lookup(&[("X", "y")]);
        let err = expand_env_with("${X", get).unwrap_err();
        assert!(err.contains("unterminated"), "err: {err}");
    }

    #[test]
    fn invalid_var_name_errors() {
        let get = lookup(&[("1BAD", "y")]);
        assert!(expand_env_with("${1BAD}", get).is_err());
        assert!(expand_env_with("${}", lookup(&[])).is_err());
    }

    // --- file loading ---

    /// Unique temp path without external crates; caller must not rely on
    /// isolation beyond "did not exist before this call".
    fn temp_path(tag: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!(
            "quak-db-config-test-{tag}-{}-{nanos}.yml",
            std::process::id()
        ))
    }

    struct TempFile(PathBuf);

    impl TempFile {
        fn write(tag: &str, contents: &str) -> Self {
            let path = temp_path(tag);
            std::fs::write(&path, contents).unwrap();
            Self(path)
        }
    }

    impl Drop for TempFile {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }

    #[test]
    fn missing_file_returns_empty_connections() {
        let path = temp_path("missing");
        let loaded = load_from_path(&path).unwrap();
        assert!(loaded.connections.is_empty());
        assert_eq!(loaded.path, path.display().to_string());
    }

    #[test]
    fn minimal_connection_gets_defaults() {
        let file = TempFile::write(
            "minimal",
            r#"
connections:
  - id: local
    name: Local
    host: localhost
    database: app
    username: postgres
"#,
        );
        let loaded = load_from_path(&file.0).unwrap();
        assert_eq!(loaded.connections.len(), 1);
        let c = &loaded.connections[0];
        assert_eq!(c.id, "local");
        assert_eq!(c.name, "Local");
        assert_eq!(c.host, "localhost");
        assert_eq!(c.database, "app");
        assert_eq!(c.username, "postgres");
        assert_eq!(c.port, 5432);
        assert_eq!(c.password, None);
        assert_eq!(c.ssl_mode, SslMode::Prefer);
        assert!(!c.read_only);
        assert_eq!(c.env_tag, None);
    }

    #[test]
    fn full_connection_round_trips() {
        let file = TempFile::write(
            "full",
            r#"
connections:
  - id: prod
    name: Production
    host: db.prod.internal
    port: 6432
    database: shop
    username: reader
    password: hunter2
    ssl_mode: verify-full
    read_only: true
    env_tag: production
"#,
        );
        let loaded = load_from_path(&file.0).unwrap();
        let c = &loaded.connections[0];
        assert_eq!(c.port, 6432);
        assert_eq!(c.password.as_deref(), Some("hunter2"));
        assert_eq!(c.ssl_mode, SslMode::VerifyFull);
        assert!(c.read_only);
        assert_eq!(c.env_tag.as_deref(), Some("production"));
    }

    #[test]
    fn multiple_connections_preserve_order() {
        let file = TempFile::write(
            "multi",
            r#"
connections:
  - { id: a, name: A, host: h1, database: d, username: u }
  - { id: b, name: B, host: h2, database: d, username: u }
"#,
        );
        let loaded = load_from_path(&file.0).unwrap();
        let ids: Vec<_> = loaded.connections.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(ids, ["a", "b"]);
    }

    #[test]
    fn empty_file_means_no_connections() {
        let file = TempFile::write("empty", "");
        let loaded = load_from_path(&file.0).unwrap();
        assert!(loaded.connections.is_empty());
    }

    #[test]
    fn env_expansion_applies_to_string_fields() {
        let connection: YamlConnection = serde_yaml::from_str(
            r#"
id: envtest
name: "${CFG_TEST_NAME} db"
host: db.${CFG_TEST_DOMAIN}
database: app
username: "${CFG_TEST_USER}"
password: "${CFG_TEST_PASSWORD}"
env_tag: "${CFG_TEST_TAG}"
"#,
        )
        .unwrap();
        let c = connection
            .expand_with(lookup(&[
                ("CFG_TEST_NAME", "Staging"),
                ("CFG_TEST_DOMAIN", "example.com"),
                ("CFG_TEST_USER", "svc"),
                ("CFG_TEST_PASSWORD", "s3cret"),
                ("CFG_TEST_TAG", "staging"),
            ]))
            .unwrap();
        assert_eq!(c.name, "Staging db");
        assert_eq!(c.host, "db.example.com");
        assert_eq!(c.username, "svc");
        assert_eq!(c.password.as_deref(), Some("s3cret"));
        assert_eq!(c.env_tag.as_deref(), Some("staging"));
    }

    #[test]
    fn missing_env_var_names_connection_and_var() {
        let file = TempFile::write(
            "missing-env",
            r#"
connections:
  - id: broken
    name: Broken
    host: localhost
    database: app
    username: postgres
    password: "${QUAK_DB_TEST_DEFINITELY_UNSET_VAR}"
"#,
        );
        let err = load_from_path(&file.0).unwrap_err();
        assert!(err.contains("broken"), "err: {err}");
        assert!(err.contains("password"), "err: {err}");
        assert!(
            err.contains("QUAK_DB_TEST_DEFINITELY_UNSET_VAR"),
            "err: {err}"
        );
        assert!(
            !err.contains("not set: "),
            "err must not leak values: {err}"
        );
    }

    #[test]
    fn malformed_yaml_names_path() {
        let file = TempFile::write("malformed", "connections:\n  - id: [unclosed\n");
        let err = load_from_path(&file.0).unwrap_err();
        assert!(err.contains("malformed"), "err: {err}");
        assert!(err.contains(&file.0.display().to_string()), "err: {err}");
    }

    #[test]
    fn missing_required_field_names_path() {
        let file = TempFile::write("missing-field", "connections:\n  - id: x\n    name: X\n");
        let err = load_from_path(&file.0).unwrap_err();
        assert!(err.contains("missing field"), "err: {err}");
        assert!(err.contains(&file.0.display().to_string()), "err: {err}");
    }

    #[test]
    fn unreadable_directory_as_file_errors() {
        // A directory at the config path is unreadable as a file.
        let dir = std::env::temp_dir().join(format!(
            "quak-db-config-test-dir-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&dir).unwrap();
        let err = load_from_path(&dir).unwrap_err();
        std::fs::remove_dir(&dir).unwrap();
        assert!(err.contains("cannot read config file"), "err: {err}");
    }
}
