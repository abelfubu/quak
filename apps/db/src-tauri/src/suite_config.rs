//! Shared quak suite configuration.
//!
//! `global.yml` owns cross-app preferences. `db.yml` owns connections and
//! database preferences. Writes are serialized and use temp-file + rename so
//! readers never observe a partial YAML document.

use std::fs::{OpenOptions, rename};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_yaml::{Mapping, Value};

use crate::config::{LoadedConfig, YamlConnection};
use crate::db::ConnectionConfig;

static WRITE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct GlobalSettings {
    pub theme: String,
    pub color_theme: String,
    pub primary_color: Option<String>,
    pub primary_color_light: Option<String>,
    pub primary_color_dark: Option<String>,
    pub relative_line_numbers: bool,
    pub escape_clears_visual: bool,
    pub vim_navigation: bool,
    #[serde(flatten)]
    pub extra: Mapping,
}

impl Default for GlobalSettings {
    fn default() -> Self {
        Self {
            theme: "system".into(),
            color_theme: "github".into(),
            primary_color: None,
            primary_color_light: None,
            primary_color_dark: None,
            relative_line_numbers: false,
            escape_clears_visual: true,
            vim_navigation: true,
            extra: Mapping::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct DbPreferences {
    pub row_limit: u32,
    pub vim_navigation: bool,
    #[serde(flatten)]
    pub extra: Mapping,
}

impl Default for DbPreferences {
    fn default() -> Self {
        Self {
            row_limit: 250,
            vim_navigation: true,
            extra: Mapping::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct DbFile {
    version: u32,
    connections: Vec<YamlConnection>,
    preferences: DbPreferences,
    #[serde(flatten)]
    extra: Mapping,
}

impl Default for DbFile {
    fn default() -> Self {
        Self {
            version: 1,
            connections: Vec::new(),
            preferences: DbPreferences::default(),
            extra: Mapping::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SuiteSettings {
    pub global: GlobalSettings,
    pub db: DbPreferences,
}

pub fn config_dir() -> Result<PathBuf, String> {
    if let Some(path) = std::env::var_os("QUAK_CONFIG_DIR") {
        return Ok(PathBuf::from(path));
    }
    if let Some(path) = std::env::var_os("XDG_CONFIG_HOME") {
        return Ok(PathBuf::from(path).join("quak"));
    }
    #[cfg(unix)]
    let base = std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config"));
    #[cfg(windows)]
    let base = std::env::var_os("APPDATA").map(PathBuf::from);
    #[cfg(all(not(unix), not(windows)))]
    let base = std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config"));
    base.map(|path| path.join("quak"))
        .ok_or_else(|| "cannot resolve the quak config directory".to_string())
}

pub fn db_path() -> Result<PathBuf, String> {
    Ok(config_dir()?.join("db.yml"))
}

fn default_store() -> Result<SuiteStore, String> {
    Ok(SuiteStore {
        root: config_dir()?,
    })
}

pub fn load_db_config() -> Result<LoadedConfig, String> {
    default_store()?.load()
}

pub fn load_suite_settings() -> Result<SuiteSettings, String> {
    let _guard = WRITE_LOCK
        .lock()
        .map_err(|_| "config lock poisoned".to_string())?;
    let store = default_store()?;
    load_suite_settings_at(&store)
}

fn load_suite_settings_at(store: &SuiteStore) -> Result<SuiteSettings, String> {
    let global_existed = store.global_path().exists();
    let (_, db) = store.ensure()?;
    let mut global = store.read_global()?.unwrap_or_default();
    // Migrate the original DB-local preference without overriding an explicit
    // suite-wide value on subsequent launches.
    if !global_existed || !store.global_has_key("vimNavigation")? {
        global.vim_navigation = db.preferences.vim_navigation;
    }
    Ok(SuiteSettings {
        global,
        db: db.preferences,
    })
}

pub fn save_ui_connection(connection: ConnectionConfig) -> Result<LoadedConfig, String> {
    let _guard = WRITE_LOCK
        .lock()
        .map_err(|_| "config lock poisoned".to_string())?;
    save_connection_at(&default_store()?, &connection)
}

fn save_connection_at(
    store: &SuiteStore,
    connection: &ConnectionConfig,
) -> Result<LoadedConfig, String> {
    let (_, mut db) = store.ensure()?;
    if let Some(existing) = db
        .connections
        .iter_mut()
        .find(|item| item.id() == connection.id)
    {
        existing.update_from_config(connection);
    } else {
        db.connections.push(YamlConnection::from_config(connection));
    }
    store.write_db(&db)?;
    store.load_unlocked()
}

pub fn remove_ui_connection(id: &str) -> Result<LoadedConfig, String> {
    let _guard = WRITE_LOCK
        .lock()
        .map_err(|_| "config lock poisoned".to_string())?;
    remove_connection_at(&default_store()?, id)
}

fn remove_connection_at(store: &SuiteStore, id: &str) -> Result<LoadedConfig, String> {
    let (_, mut db) = store.ensure()?;
    db.connections.retain(|connection| connection.id() != id);
    store.write_db(&db)?;
    store.load_unlocked()
}

pub fn save_suite_settings(settings: SuiteSettings) -> Result<SuiteSettings, String> {
    let _guard = WRITE_LOCK
        .lock()
        .map_err(|_| "config lock poisoned".to_string())?;
    let store = default_store()?;
    let (_, mut db) = store.ensure()?;
    let mut global = store.read_global()?.unwrap_or_default();
    global.theme = if valid_theme(&settings.global.theme) {
        settings.global.theme
    } else {
        "system".into()
    };
    if !matches!(settings.global.color_theme.as_str(), "github" | "tokyo-night" | "catppuccin" | "gruvbox") {
        global.color_theme = "github".into();
    } else {
        global.color_theme = settings.global.color_theme;
    }
    global.primary_color =
        valid_color(settings.global.primary_color.as_deref()).map(str::to_string);
    if settings.global.primary_color_light.is_some() {
        global.primary_color_light =
            valid_color(settings.global.primary_color_light.as_deref()).map(str::to_string);
    }
    if settings.global.primary_color_dark.is_some() {
        global.primary_color_dark =
            valid_color(settings.global.primary_color_dark.as_deref()).map(str::to_string);
    }
    global.relative_line_numbers = settings.global.relative_line_numbers;
    global.escape_clears_visual = settings.global.escape_clears_visual;
    global.vim_navigation = settings.global.vim_navigation;
    db.preferences.row_limit = if valid_row_limit(settings.db.row_limit) {
        settings.db.row_limit
    } else {
        250
    };
    db.preferences.vim_navigation = settings.global.vim_navigation;
    store.write_global(&global)?;
    store.write_db(&db)?;
    Ok(SuiteSettings {
        global,
        db: db.preferences,
    })
}

struct SuiteStore {
    root: PathBuf,
}

impl SuiteStore {
    fn db_path(&self) -> PathBuf {
        self.root.join("db.yml")
    }

    fn global_path(&self) -> PathBuf {
        self.root.join("global.yml")
    }

    fn read_global(&self) -> Result<Option<GlobalSettings>, String> {
        read_yaml(&self.global_path())
    }

    fn ensure(&self) -> Result<(bool, DbFile), String> {
        let db_existed = self.db_path().exists();
        let global_existed = self.global_path().exists();
        let mut db = if db_existed {
            read_yaml(&self.db_path())?.unwrap_or_default()
        } else {
            DbFile::default()
        };
        if !db_existed {
            db.version = 1;
            self.write_db(&db)?;
        }
        if !global_existed {
            self.write_global(&GlobalSettings::default())?;
        }
        Ok((db_existed, db))
    }

    fn load(&self) -> Result<LoadedConfig, String> {
        let _guard = WRITE_LOCK
            .lock()
            .map_err(|_| "config lock poisoned".to_string())?;
        self.load_unlocked()
    }

    fn load_unlocked(&self) -> Result<LoadedConfig, String> {
        let (_, db) = self.ensure()?;
        let connections = db
            .connections
            .into_iter()
            .map(YamlConnection::expand)
            .collect::<Result<Vec<_>, _>>()?;
        Ok(LoadedConfig {
            path: self.db_path().display().to_string(),
            connections,
        })
    }

    fn global_has_key(&self, key: &str) -> Result<bool, String> {
        let value: Option<Value> = read_yaml(&self.global_path())?;
        Ok(value
            .and_then(|value| value.as_mapping().map(|mapping| mapping.contains_key(&Value::String(key.into()))))
            .unwrap_or(false))
    }

    fn write_db(&self, value: &DbFile) -> Result<(), String> {
        let mut value = value.clone();
        remove_extra_fields(
            &mut value.extra,
            &["version", "connections", "preferences", "migration"],
        );
        remove_extra_fields(&mut value.preferences.extra, &["rowLimit", "vimNavigation"]);
        write_yaml(&self.db_path(), &value)
    }

    fn write_global(&self, value: &GlobalSettings) -> Result<(), String> {
        let mut value = value.clone();
        remove_extra_fields(
            &mut value.extra,
            &[
                "theme",
                "colorTheme",
                "primaryColor",
                "primaryColorLight",
                "primaryColorDark",
                "relativeLineNumbers",
                "escapeClearsVisual",
                "vimNavigation",
            ],
        );
        write_yaml(&self.global_path(), &value)
    }
}

fn valid_theme(value: &str) -> bool {
    matches!(value, "system" | "light" | "dark")
}

fn valid_row_limit(value: u32) -> bool {
    matches!(value, 100 | 250 | 500 | 1000)
}

fn valid_color(value: Option<&str>) -> Option<&str> {
    value.filter(|value| {
        value.len() == 7
            && value.starts_with('#')
            && value[1..]
                .chars()
                .all(|character| character.is_ascii_hexdigit())
    })
}

fn read_yaml<T: for<'de> Deserialize<'de>>(path: &Path) -> Result<Option<T>, String> {
    match std::fs::read_to_string(path) {
        Ok(raw) => serde_yaml::from_str::<Option<T>>(&raw)
            .map_err(|error| format!("malformed config file {}: {error}", path.display())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!(
            "cannot read config file {}: {error}",
            path.display()
        )),
    }
}

fn remove_extra_fields(extra: &mut Mapping, reserved: &[&str]) {
    for key in reserved {
        extra.remove(Value::String((*key).into()));
    }
}

fn write_yaml<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| format!("config path has no parent: {}", path.display()))?;
    std::fs::create_dir_all(parent).map_err(|error| {
        format!(
            "cannot create config directory {}: {error}",
            parent.display()
        )
    })?;
    let yaml = serde_yaml::to_string(value)
        .map_err(|error| format!("cannot serialize config {}: {error}", path.display()))?;
    let unique = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let file_name = path.file_name().unwrap_or_default().to_string_lossy();
    let temp = parent.join(format!(
        ".{file_name}.{}.{}.tmp",
        std::process::id(),
        unique
    ));
    let result = (|| -> Result<(), String> {
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&temp).map_err(|error| {
            format!("cannot create temporary config {}: {error}", temp.display())
        })?;
        file.write_all(yaml.as_bytes())
            .and_then(|_| file.sync_all())
            .map_err(|error| format!("cannot write config {}: {error}", temp.display()))?;
        rename(&temp, path)
            .map_err(|error| format!("cannot replace config {}: {error}", path.display()))?;
        Ok(())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{DatabaseEngine, SslMode};

    struct TempDir(PathBuf);
    impl TempDir {
        fn new(tag: &str) -> Self {
            let unique = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = std::env::temp_dir()
                .join(format!("quak-suite-{tag}-{}-{unique}", std::process::id()));
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn store(root: &Path) -> SuiteStore {
        SuiteStore {
            root: root.to_path_buf(),
        }
    }

    fn connection(id: &str, password: Option<&str>) -> ConnectionConfig {
        ConnectionConfig {
            id: id.into(),
            engine: DatabaseEngine::Postgres,
            name: id.into(),
            host: "localhost".into(),
            port: 5432,
            database: "postgres".into(),
            username: "postgres".into(),
            password: password.map(str::to_string),
            ssl_mode: SslMode::Disable,
            read_only: false,
            env_tag: None,
        }
    }

    #[test]
    fn vim_navigation_is_global_and_migrates_legacy_db_preferences() {
        let root = TempDir::new("vim-global");
        let store = store(&root.0);
        std::fs::write(
            store.db_path(),
            "version: 1\npreferences:\n  vimNavigation: false\n",
        )
        .unwrap();
        std::fs::write(store.global_path(), "theme: system\n").unwrap();
        let settings = load_suite_settings_at(&store).unwrap();
        assert!(!settings.global.vim_navigation);
        store.write_global(&settings.global).unwrap();
        let raw = std::fs::read_to_string(store.global_path()).unwrap();
        assert!(raw.contains("vimNavigation: false"));
    }

    #[test]
    fn persists_dedicated_light_and_dark_accents() {
        let root = TempDir::new("accent-colors");
        let store = store(&root.0);
        std::fs::write(
            store.global_path(),
            "theme: system\nprimaryColor: '#3b82f6'\nprimaryColorLight: '#000000'\nprimaryColorDark: '#ffffff'\n",
        )
        .unwrap();
        let settings = load_suite_settings_at(&store).unwrap();
        assert_eq!(settings.global.primary_color_light.as_deref(), Some("#000000"));
        assert_eq!(settings.global.primary_color_dark.as_deref(), Some("#ffffff"));
        store.write_global(&settings.global).unwrap();
        let raw = std::fs::read_to_string(store.global_path()).unwrap();
        assert!(raw.contains("primaryColorLight:"));
        assert!(raw.contains("primaryColorDark:"));
        let reloaded = load_suite_settings_at(&store).unwrap();
        assert_eq!(reloaded.global.primary_color_light.as_deref(), Some("#000000"));
        assert_eq!(reloaded.global.primary_color_dark.as_deref(), Some("#ffffff"));
    }

    #[test]
    fn loads_current_yaml_and_preserves_unknown_fields_without_duplicate_keys() {
        let root = TempDir::new("current");
        let store = store(&root.0);
        store.ensure().unwrap();
        std::fs::write(
            store.db_path(),
            "version: 1\nfuture_top: keep\nconnections:\n  - id: local\n    name: Local\n    host: localhost\n    database: postgres\n    username: postgres\n    password: secret\n    future_field: keep-me\n",
        )
        .unwrap();
        let loaded = store.load().unwrap();
        assert_eq!(loaded.connections[0].id, "local");
        assert_eq!(loaded.connections[0].password.as_deref(), Some("secret"));
        store.ensure().unwrap();
        let raw = std::fs::read_to_string(store.db_path()).unwrap();
        assert!(raw.contains("future_top: keep"));
        assert!(raw.contains("future_field: keep-me"));
        assert!(raw.contains("password: secret"));
        assert!(!raw.contains("legacyYamlImported"));
        assert_eq!(raw.lines().filter(|line| *line == "version: 1").count(), 1);
    }

    #[test]
    fn preserves_environment_placeholders_on_blank_password_update() {
        let root = TempDir::new("env");
        let store = store(&root.0);
        store.ensure().unwrap();
        std::fs::write(
            store.db_path(),
            "version: 1\nconnections:\n  - id: env\n    name: Env\n    host: ${QUAK_TEST_HOST}\n    database: postgres\n    username: postgres\n    password: ${QUAK_TEST_PASSWORD}\n",
        )
        .unwrap();
        let (_, mut file) = store.ensure().unwrap();
        file.connections[0].update_from_config(&connection("env", None));
        store.write_db(&file).unwrap();
        let raw = std::fs::read_to_string(store.db_path()).unwrap();
        assert!(raw.contains("${QUAK_TEST_PASSWORD}"));
    }

    #[test]
    fn save_preserves_unknown_fields_and_literal_password() {
        let root = TempDir::new("save");
        let store = store(&root.0);
        store.ensure().unwrap();
        let (_, mut file) = store.ensure().unwrap();
        file.extra.insert("future_top".into(), "keep".into());
        store.write_db(&file).unwrap();
        let loaded = save_connection_at(&store, &connection("local", Some("save-me"))).unwrap();
        assert_eq!(loaded.connections[0].password.as_deref(), Some("save-me"));
        let raw = std::fs::read_to_string(store.db_path()).unwrap();
        assert!(raw.contains("future_top: keep"));
        assert!(raw.contains("password: save-me"));
    }

    #[test]
    fn removed_connections_stay_removed() {
        let root = TempDir::new("remove");
        let store = store(&root.0);
        save_connection_at(&store, &connection("local", Some("secret"))).unwrap();
        let loaded = remove_connection_at(&store, "local").unwrap();
        assert!(loaded.connections.is_empty());
        save_connection_at(&store, &connection("other", None)).unwrap();
        assert!(
            !std::fs::read_to_string(store.db_path())
                .unwrap()
                .contains("id: local")
        );
    }
}
