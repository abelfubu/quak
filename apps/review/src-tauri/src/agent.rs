use crate::github::GithubReviewSubmission;
use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

const MAX_ARTIFACT_BYTES: u64 = 20 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentFeedbackResult {
    pub id: String,
    pub path: String,
}

fn reviews_dir() -> Result<PathBuf, String> {
    if let Some(path) = std::env::var_os("QUAK_REVIEW_DIR") {
        return Ok(PathBuf::from(path));
    }
    let home = std::env::var_os("HOME").ok_or("Could not locate the home directory.")?;
    Ok(PathBuf::from(home).join(".quak").join("reviews"))
}

fn validate_review_id(review_id: &str) -> Result<(), String> {
    if review_id.is_empty()
        || review_id.len() > 128
        || matches!(review_id, "." | "..")
        || !review_id
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.'))
    {
        return Err("Invalid agent review ID. Use 1–128 ASCII letters, numbers, dots, dashes, or underscores.".into());
    }
    Ok(())
}

fn artifact_path(review_id: &str, suffix: &str) -> Result<PathBuf, String> {
    validate_review_id(review_id)?;
    Ok(reviews_dir()?.join(format!("{review_id}{suffix}")))
}

fn reject_symlink(path: &Path) -> Result<fs::Metadata, String> {
    let metadata = fs::symlink_metadata(path)
        .map_err(|error| format!("Could not read agent review {}: {error}", path.display()))?;
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err("Agent review must be a regular file, not a symlink.".into());
    }
    if metadata.len() > MAX_ARTIFACT_BYTES {
        return Err("Agent review exceeds the 20 MiB size limit.".into());
    }
    Ok(metadata)
}

pub fn load_agent_review(review_id: &str) -> Result<serde_json::Value, String> {
    let path = artifact_path(review_id, ".json")?;
    reject_symlink(&path)?;
    let raw = fs::read_to_string(&path)
        .map_err(|error| format!("Could not read agent review {}: {error}", path.display()))?;
    serde_json::from_str(&raw).map_err(|error| format!("Invalid agent review JSON: {error}"))
}

pub fn submit_agent_review(
    review_id: &str,
    submission: &GithubReviewSubmission,
) -> Result<AgentFeedbackResult, String> {
    validate_review_id(review_id)?;
    if submission.event != "comment" {
        return Err("Agent reviews support only the comment event.".into());
    }
    if submission.body.trim().is_empty() && submission.comments.is_empty() {
        return Err("Add a review summary or at least one comment.".into());
    }
    for comment in &submission.comments {
        let path = Path::new(&comment.path);
        if comment.body.trim().is_empty()
            || comment.line == 0
            || !matches!(comment.side.as_str(), "LEFT" | "RIGHT")
            || path.is_absolute()
            || path.components().any(|part| matches!(part, std::path::Component::ParentDir))
        {
            return Err("Agent feedback contains an invalid comment.".into());
        }
        if let Some(start) = comment.start_line {
            if start == 0
                || start >= comment.line
                || comment.start_side.as_deref().is_some_and(|side| side != comment.side)
            {
                return Err("Agent feedback contains an invalid comment range.".into());
            }
        }
    }

    let directory = reviews_dir()?;
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Could not create agent review directory: {error}"))?;
    let path = artifact_path(review_id, ".feedback.json")?;
    let temporary = directory.join(format!(".{review_id}.{}.feedback.tmp", std::process::id()));
    let payload = serde_json::json!({
        "id": format!("agent-feedback:{review_id}"),
        "reviewId": review_id,
        "body": submission.body,
        "event": submission.event,
        "commitId": submission.commit_id,
        "comments": submission.comments,
    });
    let json = serde_json::to_vec_pretty(&payload)
        .map_err(|error| format!("Could not encode agent feedback: {error}"))?;
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temporary)
        .map_err(|error| format!("Could not create temporary agent feedback: {error}"))?;
    if let Err(error) = file.write_all(&json).and_then(|_| file.sync_all()) {
        let _ = fs::remove_file(&temporary);
        return Err(format!("Could not write agent feedback: {error}"));
    }
    fs::rename(&temporary, &path).map_err(|error| {
        let _ = fs::remove_file(&temporary);
        format!("Could not publish agent feedback: {error}")
    })?;
    Ok(AgentFeedbackResult {
        id: format!("agent-feedback:{review_id}"),
        path: path.display().to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_agent_review_ids() {
        for id in ["demo", "agent-1", "review.test_2"] {
            assert!(validate_review_id(id).is_ok());
        }
        for id in ["", ".", "..", "../secret", "a/b", "a\\b", "bad id", "é"] {
            assert!(validate_review_id(id).is_err(), "accepted {id:?}");
        }
        assert!(validate_review_id(&"a".repeat(129)).is_err());
    }

    #[test]
    fn builds_paths_inside_the_review_directory() {
        let directory = reviews_dir().unwrap();
        assert_eq!(artifact_path("demo", ".json").unwrap(), directory.join("demo.json"));
        assert_eq!(artifact_path("demo", ".feedback.json").unwrap(), directory.join("demo.feedback.json"));
    }
}
