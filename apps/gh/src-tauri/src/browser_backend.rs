use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::Value;

use crate::{browser, config, github, review_app};

/// Transport-neutral entry point for the GH command surface. Mirrors the
/// Tauri-registered commands so a browser transport can reuse the same Rust
/// implementation without going through the Tauri invoke handler.
pub async fn dispatch(
    command: &str,
    args: Value,
    cache: &github::DetailCache,
) -> Result<Value, String> {
    match command {
        "plugin:app|version" => Ok(Value::String(env!("CARGO_PKG_VERSION").to_string())),
        "load_review_config" => to_json(config::load_review_config()?),
        "load_appearance_settings" => to_json(config::load_appearance_settings()?),
        "save_appearance_settings" => {
            let args = decode_args::<SaveAppearanceSettingsArgs>(args)?;
            to_json(config::save_appearance_settings(args.settings)?)
        }
        "github_user" => to_json(github::github_user().await?),
        "github_accounts" => to_json(github::github_accounts().await?),
        "github_switch_account" => {
            let args = decode_args::<SwitchAccountArgs>(args)?;
            github::github_switch_account(args.username, args.hostname).await?;
            Ok(Value::Null)
        }
        "search_prs" => {
            let args = decode_args::<SearchPrsArgs>(args)?;
            to_json(github::search_prs_with_cache(args.queries, args.force_refresh, cache).await?)
        }
        "approve_pr" => {
            let args = decode_args::<ApprovePrArgs>(args)?;
            github::approve_pr(args.pr, args.message).await?;
            Ok(Value::Null)
        }
        "submit_review" => {
            let args = decode_args::<SubmitReviewArgs>(args)?;
            github::submit_review(
                args.repo,
                args.number,
                args.event,
                args.body,
                args.comments,
                args.force,
            )
            .await?;
            Ok(Value::Null)
        }
        "review_reply" => {
            let args = decode_args::<ReviewReplyArgs>(args)?;
            github::review_reply(
                args.repo,
                args.number,
                args.comment_id,
                args.thread_id,
                args.body,
            )
            .await?;
            Ok(Value::Null)
        }
        "list_labels" => {
            let args = decode_args::<RepoArgs>(args)?;
            to_json(github::list_labels(args.repo).await?)
        }
        "add_labels" => {
            let args = decode_args::<AddLabelsArgs>(args)?;
            github::add_labels(args.pr, args.labels).await?;
            Ok(Value::Null)
        }
        "list_reviewers" => {
            let args = decode_args::<ListReviewersArgs>(args)?;
            to_json(github::list_reviewers(args.repo, args.author, args.requested).await?)
        }
        "request_reviewers" => {
            let args = decode_args::<RequestReviewersArgs>(args)?;
            github::request_reviewers(args.pr, args.reviewers).await?;
            Ok(Value::Null)
        }
        "assign_self" => {
            let args = decode_args::<PrArgs>(args)?;
            github::assign_self(args.pr).await?;
            Ok(Value::Null)
        }
        "mark_pr_ready" => {
            let args = decode_args::<MarkPrReadyArgs>(args)?;
            github::mark_pr_ready(args.pr, args.force).await?;
            Ok(Value::Null)
        }
        "merge_pr" => {
            let args = decode_args::<MergePrArgs>(args)?;
            to_json(github::merge_pr(args.pr, args.strategy).await?)
        }
        "open_pr" => {
            let args = decode_args::<OpenPrArgs>(args)?;
            browser::open_pr(args.url).await?;
            Ok(Value::Null)
        }
        "open_quak_review" => {
            let args = decode_args::<OpenQuakReviewArgs>(args)?;
            review_app::open_quak_review(args.repo, args.number).await?;
            Ok(Value::Null)
        }
        _ => Err(format!("Unknown command '{command}'")),
    }
}

fn to_json<T: serde::Serialize>(value: T) -> Result<Value, String> {
    serde_json::to_value(value).map_err(|error| error.to_string())
}

fn decode_args<T: DeserializeOwned>(args: Value) -> Result<T, String> {
    serde_json::from_value(args).map_err(|error| format!("invalid arguments: {error}"))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveAppearanceSettingsArgs {
    settings: config::AppearanceSettings,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SwitchAccountArgs {
    username: String,
    hostname: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchPrsArgs {
    queries: Vec<(String, String, String)>,
    force_refresh: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PrArgs {
    pr: github::PullRequest,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApprovePrArgs {
    pr: github::PullRequest,
    message: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SubmitReviewArgs {
    repo: String,
    number: u32,
    event: String,
    body: Option<String>,
    comments: Option<Vec<github::ReviewCommentInput>>,
    force: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReviewReplyArgs {
    repo: String,
    number: u32,
    comment_id: Option<u64>,
    thread_id: Option<String>,
    body: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RepoArgs {
    repo: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddLabelsArgs {
    pr: github::PullRequest,
    labels: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListReviewersArgs {
    repo: String,
    author: Option<String>,
    requested: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RequestReviewersArgs {
    pr: github::PullRequest,
    reviewers: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MarkPrReadyArgs {
    pr: github::PullRequest,
    force: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MergePrArgs {
    pr: github::PullRequest,
    strategy: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OpenPrArgs {
    url: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OpenQuakReviewArgs {
    repo: String,
    number: u64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn version_returns_the_cargo_package_version() {
        let cache = github::DetailCache::default();
        let result = dispatch("plugin:app|version", Value::Null, &cache).await;
        assert_eq!(
            result.unwrap(),
            Value::String(env!("CARGO_PKG_VERSION").into())
        );
    }

    #[tokio::test]
    async fn rejects_unknown_commands() {
        let cache = github::DetailCache::default();
        let error = dispatch("search_prs; DROP TABLE", Value::Null, &cache)
            .await
            .unwrap_err();
        assert!(
            error.contains("Unknown command"),
            "unexpected error: {error}"
        );
    }

    #[test]
    fn search_prs_args_decode_camel_case_and_tuple_queries() {
        let args: SearchPrsArgs = decode_args(serde_json::json!({
            "queries": [["mine", "Mine", "author:@me"]],
            "forceRefresh": true
        }))
        .unwrap();
        assert_eq!(
            args.queries,
            vec![(
                "mine".to_string(),
                "Mine".to_string(),
                "author:@me".to_string()
            )]
        );
        assert!(args.force_refresh);
    }

    #[test]
    fn submit_review_decodes_omitted_and_null_optionals() {
        let required = serde_json::json!({ "repo": "quak/db", "number": 42, "event": "COMMENT" });
        let omitted: SubmitReviewArgs = decode_args(required.clone()).unwrap();
        assert!(omitted.body.is_none());
        assert!(omitted.comments.is_none());
        assert!(omitted.force.is_none());

        let explicit_null: SubmitReviewArgs = decode_args(serde_json::json!({
            "repo": "quak/db",
            "number": 42,
            "event": "APPROVE",
            "body": null,
            "comments": null,
            "force": null
        }))
        .unwrap();
        assert!(explicit_null.body.is_none());
        assert!(explicit_null.comments.is_none());
        assert!(explicit_null.force.is_none());

        let populated: SubmitReviewArgs = decode_args(serde_json::json!({
            "repo": "quak/db",
            "number": 42,
            "event": "COMMENT",
            "body": "Please fix",
            "comments": [{ "path": "src/lib.rs", "line": 7, "threadId": "PRRT_1", "inReplyTo": 9001 }],
            "force": false
        }))
        .unwrap();
        assert_eq!(populated.body.as_deref(), Some("Please fix"));
        assert_eq!(populated.comments.as_ref().unwrap().len(), 1);
        let comment = &populated.comments.as_ref().unwrap()[0];
        assert_eq!(comment.path, "src/lib.rs");
        assert_eq!(comment.line, Some(7));
        assert_eq!(comment.thread_id.as_deref(), Some("PRRT_1"));
        assert_eq!(comment.in_reply_to, Some(9001));
        assert_eq!(populated.force, Some(false));
    }

    #[test]
    fn reply_ready_merge_and_reviewer_args_decode_optionals() {
        let reply: ReviewReplyArgs = decode_args(serde_json::json!({
            "repo": "quak/db",
            "number": 42,
            "body": "Thanks!",
            "threadId": "PRRT_1"
        }))
        .unwrap();
        assert!(reply.comment_id.is_none());
        assert_eq!(reply.thread_id.as_deref(), Some("PRRT_1"));

        let ready: MarkPrReadyArgs =
            decode_args(serde_json::json!({ "pr": minimal_pr() })).unwrap();
        assert!(ready.force.is_none());
        let forced: MarkPrReadyArgs =
            decode_args(serde_json::json!({ "pr": minimal_pr(), "force": true })).unwrap();
        assert_eq!(forced.force, Some(true));

        let merge: MergePrArgs =
            decode_args(serde_json::json!({ "pr": minimal_pr(), "strategy": null })).unwrap();
        assert!(merge.strategy.is_none());
        let squash: MergePrArgs =
            decode_args(serde_json::json!({ "pr": minimal_pr(), "strategy": "squash" })).unwrap();
        assert_eq!(squash.strategy.as_deref(), Some("squash"));

        let reviewers: ListReviewersArgs =
            decode_args(serde_json::json!({ "repo": "quak/db" })).unwrap();
        assert!(reviewers.author.is_none());
        assert!(reviewers.requested.is_none());
        let reviewers: ListReviewersArgs = decode_args(serde_json::json!({
            "repo": "quak/db",
            "author": "ada",
            "requested": ["bob"]
        }))
        .unwrap();
        assert_eq!(reviewers.author.as_deref(), Some("ada"));
        assert_eq!(reviewers.requested, Some(vec!["bob".to_string()]));
    }

    #[test]
    fn pull_request_arguments_use_camel_case_and_defaulted_fields() {
        let mut pr = minimal_pr();
        pr["isDraft"] = serde_json::Value::Bool(true);
        pr["mergeQueuePosition"] = serde_json::Value::Null;
        let decoded: github::PullRequest =
            serde_json::from_value(pr.clone()).expect("decodes with null optional");
        assert!(decoded.is_draft);
        assert_eq!(decoded.merge_queue_position, None);
        assert!(decoded.inline_comments.is_empty());
        assert!(decoded.unresolved_thread_authors.is_empty());

        pr.as_object_mut().unwrap().remove("mergeQueuePosition");
        pr.as_object_mut().unwrap().remove("potentialCommitOid");
        let decoded: github::PullRequest =
            serde_json::from_value(pr).expect("decodes with omitted optionals");
        assert_eq!(decoded.merge_queue_position, None);
        assert_eq!(decoded.potential_commit_oid, None);
    }

    #[test]
    fn appearance_settings_arguments_are_camel_case() {
        let args: SaveAppearanceSettingsArgs = decode_args(serde_json::json!({
            "settings": { "theme": "dark", "colorTheme": "tokyo-night", "primaryColor": null }
        }))
        .unwrap();
        assert_eq!(args.settings.theme, "dark");
        assert_eq!(args.settings.color_theme, "tokyo-night");
        assert_eq!(args.settings.primary_color, None);
    }

    fn minimal_pr() -> Value {
        serde_json::json!({
            "id": "quak/db#42",
            "repo": "quak/db",
            "number": 42,
            "title": "Ship it",
            "author": "ada",
            "headRef": "feature",
            "baseRef": "main",
            "state": "OPEN",
            "isDraft": false,
            "mergeable": "MERGEABLE",
            "mergeStateStatus": "CLEAN",
            "reviewDecision": "REVIEW_REQUIRED",
            "unresolvedThreads": 0,
            "additions": 1,
            "deletions": 0,
            "changedFiles": 1,
            "commentsCount": 0,
            "checks": "SUCCESS",
            "url": "https://github.com/quak/db/pull/42",
            "createdAt": "2026-01-01T00:00:00Z",
            "updatedAt": "2026-01-02T00:00:00Z",
            "body": "",
            "sectionIds": []
        })
    }
}
