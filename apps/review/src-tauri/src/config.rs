use serde::{Deserialize, Serialize};
use serde_yaml::{Mapping, Value};
use std::fs::{OpenOptions, rename};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

static GLOBAL_WRITE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppearanceSettings {
    pub theme: String,
    pub color_theme: String,
    pub primary_color: Option<String>,
    pub primary_color_light: Option<String>,
    pub primary_color_dark: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct GlobalFile {
    theme: String,
    color_theme: String,
    primary_color: Option<String>,
    primary_color_light: Option<String>,
    primary_color_dark: Option<String>,
    #[serde(flatten)]
    extra: Mapping,
}

impl Default for GlobalFile {
    fn default() -> Self {
        Self {
            theme: "system".into(),
            color_theme: "github".into(),
            primary_color: None,
            primary_color_light: None,
            primary_color_dark: None,
            extra: Mapping::new(),
        }
    }
}

fn config_dir() -> Result<PathBuf, String> {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
        .ok_or("cannot determine config directory")?;
    Ok(base.join("quak"))
}

fn normalize_global(mut file: GlobalFile) -> GlobalFile {
    if !matches!(file.theme.as_str(), "system" | "dark" | "light") {
        file.theme = "system".into();
    }
    if !matches!(file.color_theme.as_str(), "github" | "tokyo-night" | "catppuccin" | "gruvbox") {
        file.color_theme = "github".into();
    }
    file.primary_color = file.primary_color.filter(|color| {
        color.len() == 7
            && color.starts_with('#')
            && color[1..].chars().all(|character| character.is_ascii_hexdigit())
    });
    file.primary_color_light = file.primary_color_light.filter(|color| {
        color.len() == 7
            && color.starts_with('#')
            && color[1..].chars().all(|character| character.is_ascii_hexdigit())
    });
    file.primary_color_dark = file.primary_color_dark.filter(|color| {
        color.len() == 7
            && color.starts_with('#')
            && color[1..].chars().all(|character| character.is_ascii_hexdigit())
    });
    file
}

fn appearance(file: GlobalFile) -> AppearanceSettings {
    AppearanceSettings {
        theme: file.theme,
        color_theme: file.color_theme,
        primary_color: file.primary_color,
        primary_color_light: file.primary_color_light,
        primary_color_dark: file.primary_color_dark,
    }
}

fn read_global(path: &Path) -> Result<GlobalFile, String> {
    if !path.exists() {
        return Ok(GlobalFile::default());
    }
    let raw = std::fs::read_to_string(path).map_err(|error| error.to_string())?;
    let file = serde_yaml::from_str(&raw).map_err(|error| format!("invalid global config: {error}"))?;
    Ok(normalize_global(file))
}

fn write_global(path: &Path, mut file: GlobalFile) -> Result<(), String> {
    for key in ["theme", "colorTheme", "primaryColor", "primaryColorLight", "primaryColorDark"] {
        file.extra.remove(Value::String(key.into()));
    }
    let parent = path.parent().ok_or("global config has no parent")?;
    std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let temporary = path.with_extension(format!("yml.tmp-{}", std::process::id()));
    let yaml = serde_yaml::to_string(&file).map_err(|error| error.to_string())?;
    let result = (|| -> Result<(), String> {
        let mut output = OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .open(&temporary)
            .map_err(|error| error.to_string())?;
        output.write_all(yaml.as_bytes()).map_err(|error| error.to_string())?;
        output.sync_all().map_err(|error| error.to_string())?;
        rename(&temporary, path).map_err(|error| error.to_string())?;
        set_permissions(path)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&temporary);
    }
    result
}

#[cfg(unix)]
fn set_permissions(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))
        .map_err(|error| error.to_string())
}

#[cfg(not(unix))]
fn set_permissions(_path: &Path) -> Result<(), String> {
    Ok(())
}

#[tauri::command]
pub fn load_appearance_settings() -> Result<AppearanceSettings, String> {
    read_global(&config_dir()?.join("global.yml")).map(appearance)
}

#[tauri::command]
pub fn save_appearance_settings(settings: AppearanceSettings) -> Result<AppearanceSettings, String> {
    let _guard = GLOBAL_WRITE_LOCK.lock().map_err(|_| "global config lock poisoned")?;
    let path = config_dir()?.join("global.yml");
    let mut file = read_global(&path)?;
    file.theme = settings.theme;
    file.color_theme = settings.color_theme;
    file.primary_color = settings.primary_color;
    if settings.primary_color_light.is_some() {
        file.primary_color_light = settings.primary_color_light;
    }
    if settings.primary_color_dark.is_some() {
        file.primary_color_dark = settings.primary_color_dark;
    }
    let file = normalize_global(file);
    write_global(&path, file.clone())?;
    Ok(appearance(file))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_supported_color_families_and_rejects_unknown_values() {
        for family in ["github", "tokyo-night", "catppuccin", "gruvbox"] {
            let file = GlobalFile { color_theme: family.into(), ..GlobalFile::default() };
            assert_eq!(normalize_global(file).color_theme, family);
        }
        let file = GlobalFile { color_theme: "unknown".into(), ..GlobalFile::default() };
        assert_eq!(normalize_global(file).color_theme, "github");
    }

    #[test]
    fn global_appearance_defaults_and_preserves_other_suite_keys() {
        let root = std::env::temp_dir().join(format!("quak-review-global-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let path = root.join("global.yml");
        let mut file = GlobalFile::default();
        file.extra.insert("relativeLineNumbers".into(), Value::Bool(true));
        write_global(&path, file).unwrap();
        let loaded = read_global(&path).unwrap();
        assert_eq!(loaded.theme, "system");
        assert_eq!(loaded.color_theme, "github");
        assert_eq!(loaded.primary_color_light, None);
        assert_eq!(loaded.primary_color_dark, None);
        assert_eq!(loaded.extra.get("relativeLineNumbers"), Some(&Value::Bool(true)));
        std::fs::remove_dir_all(root).unwrap();
    }
}
