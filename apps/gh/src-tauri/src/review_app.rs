fn review_deep_link(repo: &str, number: u64) -> Result<String, String> {
    let mut parts = repo.split('/');
    let owner = parts.next().unwrap_or_default();
    let name = parts.next().unwrap_or_default();
    let valid_part = |part: &str| !part.is_empty()
        && part.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'));
    if parts.next().is_some() || !valid_part(owner) || !valid_part(name) || number == 0 {
        return Err("A valid owner/repository and pull request number are required".into());
    }
    Ok(format!(
        "quak://review/open?source=github&repo={owner}%2F{name}&pr={number}"
    ))
}

#[tauri::command]
pub async fn open_quak_review(repo: String, number: u64) -> Result<(), String> {
    let url = review_deep_link(&repo, number)?;

    #[cfg(target_os = "macos")]
    {
        let status = tokio::process::Command::new("open")
            .args(["-b", "com.quak.review"])
            .arg(url)
            .status()
            .await
            .map_err(|error| format!("Could not launch quak review: {error}"))?;
        if !status.success() {
            return Err("quak review is not installed or could not be opened".into());
        }
        Ok(())
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = url;
        Err("Opening quak review from GH is currently supported on macOS".into())
    }
}

#[cfg(test)]
mod tests {
    use super::review_deep_link;

    #[test]
    fn builds_an_explicit_github_review_url() {
        assert_eq!(
            review_deep_link("quak/suite", 42).unwrap(),
            "quak://review/open?source=github&repo=quak%2Fsuite&pr=42"
        );
    }

    #[test]
    fn rejects_unsafe_or_invalid_targets() {
        for repo in ["missing", "too/many/parts", "owner/rep o", "owner/repo?admin=true", "/repo", "owner/"] {
            assert!(review_deep_link(repo, 1).is_err(), "accepted {repo}");
        }
        assert!(review_deep_link("quak/suite", 0).is_err());
    }
}
