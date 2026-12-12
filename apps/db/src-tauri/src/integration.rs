//! Agent skill discovery and managed harness symlinks.

use serde::Serialize;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

pub const SKILL: &str = include_str!("../../../../skills/quakdb/SKILL.md");
pub const SKILL_NAME: &str = "quakdb";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationStatus {
    pub id: String,
    pub name: String,
    pub path: PathBuf,
    pub detected: bool,
    pub installed: bool,
    pub blocked: bool,
    pub skill_version: &'static str,
}

#[derive(Debug, Clone)]
struct Harness {
    id: String,
    name: String,
    detection_root: PathBuf,
    skills_dir: PathBuf,
}

/// Resolves all paths from one home directory; tests never touch the real home.
pub struct IntegrationManager {
    canonical: PathBuf,
    harnesses: Vec<Harness>,
}

impl IntegrationManager {
    pub fn new(home: &Path) -> Self {
        let harness = |id: &str, name: &str, root: &str, skills: &str| Harness {
            id: id.into(),
            name: name.into(),
            detection_root: home.join(root),
            skills_dir: home.join(skills),
        };
        Self {
            canonical: home.join(".local/share/quak-db/skills").join(SKILL_NAME),
            harnesses: vec![
                harness("pi", "Pi", ".pi/agent", ".pi/agent/skills"),
                harness("claude", "Claude Code", ".claude", ".claude/skills"),
                harness("codex", "Codex", ".codex", ".codex/skills"),
            ],
        }
    }

    pub fn from_environment() -> Result<Self, String> {
        let home = std::env::var_os("HOME").ok_or("HOME is not set")?;
        Ok(Self::new(Path::new(&home)))
    }

    pub fn add_custom(&mut self, skills_dir: &Path) {
        self.harnesses.push(Harness {
            id: "custom".into(),
            name: "Custom directory".into(),
            detection_root: skills_dir.to_path_buf(),
            skills_dir: skills_dir.to_path_buf(),
        });
    }

    pub fn statuses(&self) -> Vec<IntegrationStatus> {
        self.harnesses
            .iter()
            .map(|harness| self.status(harness))
            .collect()
    }

    pub fn status_for(&self, ids: &[String]) -> Result<Vec<IntegrationStatus>, String> {
        Ok(self
            .selected(ids)?
            .iter()
            .map(|harness| self.status(harness))
            .collect::<Vec<_>>())
    }

    pub fn install(&self, ids: &[String], dry_run: bool) -> Result<Vec<IntegrationStatus>, String> {
        let selected = self.selected(ids)?;
        self.preflight(&selected)?;
        if !dry_run {
            self.write_canonical()?;
            for harness in &selected {
                let target = self.target(harness);
                if self.is_managed_link(&target) {
                    continue;
                }
                if let Some(parent) = target.parent() {
                    fs::create_dir_all(parent)
                        .map_err(|error| format!("cannot create {}: {error}", parent.display()))?;
                }
                create_dir_symlink(&self.canonical, &target)
                    .map_err(|error| format!("cannot link {}: {error}", target.display()))?;
            }
        }
        Ok(selected
            .iter()
            .map(|harness| self.status(harness))
            .collect::<Vec<_>>())
    }

    pub fn remove(&self, ids: &[String], dry_run: bool) -> Result<Vec<IntegrationStatus>, String> {
        let selected = self.selected(ids)?;
        for harness in &selected {
            let target = self.target(harness);
            if target.symlink_metadata().is_ok() && !self.is_managed_link(&target) {
                return Err(format!(
                    "refusing to remove unmanaged path: {}",
                    target.display()
                ));
            }
        }
        if !dry_run {
            for harness in &selected {
                let target = self.target(harness);
                if self.is_managed_link(&target) {
                    fs::remove_file(&target)
                        .map_err(|error| format!("cannot remove {}: {error}", target.display()))?;
                }
            }
        }
        Ok(selected
            .iter()
            .map(|harness| self.status(harness))
            .collect::<Vec<_>>())
    }

    fn selected(&self, ids: &[String]) -> Result<Vec<&Harness>, String> {
        let mut selected = Vec::new();
        for id in ids {
            let harness = self
                .harnesses
                .iter()
                .find(|harness| &harness.id == id)
                .ok_or_else(|| format!("unknown harness: {id}"))?;
            if !selected.iter().any(|item: &&Harness| item.id == harness.id) {
                selected.push(harness);
            }
        }
        Ok(selected)
    }

    fn preflight(&self, selected: &[&Harness]) -> Result<(), String> {
        for harness in selected {
            let target = self.target(harness);
            match target.symlink_metadata() {
                Ok(_) if self.is_managed_link(&target) => {}
                Ok(_) => {
                    return Err(format!(
                        "refusing to overwrite unmanaged path: {}",
                        target.display()
                    ));
                }
                Err(error) if error.kind() == ErrorKind::NotFound => {}
                Err(error) => return Err(format!("cannot inspect {}: {error}", target.display())),
            }
        }
        Ok(())
    }

    fn status(&self, harness: &Harness) -> IntegrationStatus {
        let target = self.target(harness);
        let exists = target.symlink_metadata().is_ok();
        IntegrationStatus {
            id: harness.id.clone(),
            name: harness.name.clone(),
            path: target,
            detected: harness.detection_root.exists(),
            installed: self.is_managed_link(&self.target(harness)),
            blocked: exists && !self.is_managed_link(&self.target(harness)),
            skill_version: env!("CARGO_PKG_VERSION"),
        }
    }

    fn target(&self, harness: &Harness) -> PathBuf {
        harness.skills_dir.join(SKILL_NAME)
    }

    fn is_managed_link(&self, path: &Path) -> bool {
        path.symlink_metadata()
            .map(|metadata| metadata.file_type().is_symlink())
            .unwrap_or(false)
            && fs::read_link(path)
                .map(|target| target == self.canonical)
                .unwrap_or(false)
    }

    fn write_canonical(&self) -> Result<(), String> {
        fs::create_dir_all(&self.canonical)
            .map_err(|error| format!("cannot create {}: {error}", self.canonical.display()))?;
        let destination = self.canonical.join("SKILL.md");
        let temporary = self.canonical.join(".SKILL.md.tmp");
        fs::write(&temporary, SKILL)
            .map_err(|error| format!("cannot write {}: {error}", temporary.display()))?;
        fs::rename(&temporary, &destination)
            .map_err(|error| format!("cannot replace {}: {error}", destination.display()))?;
        Ok(())
    }
}

#[cfg(unix)]
fn create_dir_symlink(target: &Path, link: &Path) -> std::io::Result<()> {
    std::os::unix::fs::symlink(target, link)
}

#[cfg(windows)]
fn create_dir_symlink(target: &Path, link: &Path) -> std::io::Result<()> {
    std::os::windows::fs::symlink_dir(target, link)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicU64, Ordering};

    static ENV_LOCK: Mutex<()> = Mutex::new(());
    static COUNTER: AtomicU64 = AtomicU64::new(0);

    struct TempDir(PathBuf);
    impl TempDir {
        fn path(&self) -> &Path {
            &self.0
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn tempdir() -> TempDir {
        let path = std::env::temp_dir().join(format!(
            "quak-integration-{}-{}",
            std::process::id(),
            uuid_simple()
        ));
        fs::create_dir_all(&path).unwrap();
        TempDir(path)
    }
    fn uuid_simple() -> String {
        use std::time::{SystemTime, UNIX_EPOCH};
        let time = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        format!("{time}-{}", COUNTER.fetch_add(1, Ordering::Relaxed))
    }
    fn with_home(home: &TempDir, action: impl FnOnce()) {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let old = std::env::var_os("HOME");
        unsafe { std::env::set_var("HOME", home.path()) };
        action();
        match old {
            Some(value) => unsafe { std::env::set_var("HOME", value) },
            None => unsafe { std::env::remove_var("HOME") },
        }
    }
    fn manager(root: &Path) -> IntegrationManager {
        IntegrationManager::new(&root.join("user"))
    }

    #[test]
    fn dry_run_writes_nothing() {
        let root = tempdir();
        let home = tempdir();
        with_home(&home, || {
            let manager = manager(root.path());
            assert!(!manager.install(&["pi".into()], true).unwrap()[0].installed);
            assert!(!root.path().join("user").exists());
            assert!(!manager.remove(&["pi".into()], true).unwrap()[0].installed);
        });
    }

    #[test]
    fn custom_directory_conflicts_are_reported() {
        let root = tempdir();
        let home = tempdir();
        with_home(&home, || {
            let custom = root.path().join("custom-skills");
            fs::create_dir_all(custom.join("quakdb")).unwrap();
            fs::write(custom.join("quakdb/SKILL.md"), "other").unwrap();
            let mut manager = manager(root.path());
            manager.add_custom(&custom);
            assert!(manager.install(&["custom".into()], false).is_err());
            assert_eq!(
                fs::read_to_string(custom.join("quakdb/SKILL.md")).unwrap(),
                "other"
            );
            assert!(manager.remove(&["custom".into()], false).is_err());
        });
    }

    #[test]
    fn write_failure_reports_and_rolls_back_new_canonical_copy() {
        let root = tempdir();
        let mut manager = manager(root.path());
        manager.canonical = root.path().join("canonical");
        let skill = manager.canonical.join("SKILL.md");
        fs::create_dir_all(&skill).unwrap();
        assert!(manager.write_canonical().is_err());
        assert!(skill.is_dir());
    }

    #[test]
    fn idempotent_install_updates_and_removes_managed_links() {
        let root = tempdir();
        let home = tempdir();
        with_home(&home, || {
            let manager = manager(root.path());
            manager.install(&["pi".into()], false).unwrap();
            let target = root.path().join("user/.pi/agent/skills/quakdb");
            assert!(target.is_symlink());
            manager.install(&["pi".into()], false).unwrap();
            manager.remove(&["pi".into()], false).unwrap();
            assert!(!target.exists());
            assert!(manager.canonical.join("SKILL.md").is_file());
        });
    }
}
