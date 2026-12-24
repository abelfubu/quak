use serde::{Deserialize, Serialize};
use serde_yaml::{Mapping, Value};
use std::collections::HashMap;
use std::fs::{OpenOptions, rename};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Section {
    pub id: String,
    pub label: String,
    pub queries: Vec<String>,
    #[serde(default)]
    pub query: Option<String>,
    #[serde(default)]
    pub view: Option<String>,
    #[serde(default)]
    pub icon: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewConfig {
    pub path: String,
    pub sections: Vec<Section>,
    pub shortcuts: HashMap<String, Vec<String>>,
    pub shortcut_sequences: HashMap<String, Vec<String>>,
    pub command_hints: HashMap<String, String>,
}

#[derive(Debug, Serialize, Deserialize)]
struct ReviewFile {
    sections: Vec<Section>,
    #[serde(default, alias = "customTabs")]
    custom_tabs: Vec<Section>,
    #[serde(default, alias = "shortcutSequences")]
    pub shortcut_sequences: HashMap<String, Vec<String>>,
    #[serde(default)]
    pub shortcuts: HashMap<String, Vec<String>>,
    #[serde(default, alias = "commandHints")]
    pub command_hints: HashMap<String, String>,
}

fn default_sections() -> Vec<Section> {
    vec![
        Section {
            id: "mine".into(),
            label: "Mine".into(),
            queries: vec!["author:@me".into()],
            query: None,
            view: Some("grouped".into()),
            icon: Some("pr".into()),
        },
        Section {
            id: "review".into(),
            label: "Review".into(),
            queries: vec!["review-requested:@me -author:@me".into()],
            query: None,
            view: Some("grouped".into()),
            icon: Some("eye".into()),
        },
    ]
}

fn config_dir() -> Result<PathBuf, String> {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
        .ok_or("cannot determine config directory")?;
    Ok(base.join("quak"))
}

pub fn review_path() -> Result<PathBuf, String> {
    Ok(config_dir()?.join("review.yml"))
}

fn normalize_section(mut section: Section) -> Option<Section> {
    if section.queries.is_empty() {
        section.queries = section
            .query
            .as_deref()
            .unwrap_or("")
            .split(" OR ")
            .map(str::trim)
            .filter(|query| !query.is_empty())
            .map(str::to_string)
            .collect();
    }
    section.view = Some(
        if matches!(section.view.as_deref(), Some("flat") | Some("list")) {
            "flat"
        } else if matches!(section.view.as_deref(), Some("stacked") | Some("stack")) {
            "stacked"
        } else {
            "grouped"
        }
        .into(),
    );
    (!section.id.is_empty() && !section.label.is_empty() && !section.queries.is_empty())
        .then_some(section)
}

fn load_from_str(path: &Path, raw: String) -> Result<ReviewConfig, String> {
    let file: ReviewFile =
        serde_yaml::from_str(&raw).map_err(|error| format!("invalid review config: {error}"))?;
    let sections = file
        .sections
        .into_iter()
        .chain(file.custom_tabs)
        .filter_map(normalize_section)
        .collect();
    Ok(ReviewConfig {
        path: path.display().to_string(),
        sections,
        shortcuts: file.shortcuts,
        shortcut_sequences: file.shortcut_sequences,
        command_hints: file.command_hints,
    })
}

#[tauri::command]
pub fn load_review_config() -> Result<ReviewConfig, String> {
    let path = review_path()?;
    std::fs::create_dir_all(path.parent().unwrap()).map_err(|error| error.to_string())?;
    if path.exists() {
        return load_from_str(
            &path,
            std::fs::read_to_string(&path).map_err(|error| error.to_string())?,
        );
    }

    let yaml = serde_yaml::to_string(&ReviewFile {
        sections: default_sections(),
        custom_tabs: Vec::new(),
        shortcut_sequences: HashMap::new(),
        shortcuts: HashMap::new(),
        command_hints: HashMap::new(),
    })
    .map_err(|error| error.to_string())?;
    std::fs::write(&path, &yaml).map_err(|error| error.to_string())?;
    set_permissions(&path)?;
    load_from_str(&path, yaml)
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
        let root = std::env::temp_dir().join(format!("quak-gh-global-{}", std::process::id()));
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

    #[test]
    fn parses_sections_and_custom_tabs() {
        let raw = r#"sections:
  - id: mine
    label: Mine
    queries: [author:@me]
customTabs:
  - id: team
    label: Team
    queries: [author:ada]
"#;
        let config = load_from_str(Path::new("/tmp/review.yml"), raw.into()).unwrap();
        assert_eq!(config.sections.len(), 2);
        assert_eq!(config.sections[1].id, "team");
    }
}
