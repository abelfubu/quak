use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Output, Stdio};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubReview {
    pub repo: String,
    pub number: u64,
    pub title: String,
    pub body: String,
    pub author: String,
    pub head_ref: String,
    pub head_sha: String,
    pub base_ref: String,
    pub url: String,
    #[serde(default)]
    pub files: Vec<GithubFile>,
    #[serde(default)]
    pub comments: Vec<GithubExistingComment>,
    #[serde(default)]
    pub threads: Vec<GithubThread>,
    pub viewer: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubFile {
    pub path: String,
    pub status: String,
    #[serde(default)]
    pub old_path: Option<String>,
    pub additions: u64,
    pub deletions: u64,
    #[serde(default)]
    pub patch: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GithubViewer {
    login: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubExistingComment {
    pub id: String,
    pub path: String,
    pub body: String,
    pub side: String,
    pub line: u64,
    pub start_line: Option<u64>,
    pub start_side: Option<String>,
    pub state: String,
    pub author: Option<String>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub parent_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubFilePage {
    pub files: Vec<GithubFile>,
    pub next_cursor: Option<String>,
    pub has_next_page: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubThread {
    pub id: String,
    pub parent_id: Option<String>,
    pub comments: Vec<GithubExistingComment>,
    pub resolved: bool,
    pub outdated: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlThreadResponse {
    data: GraphqlThreadRepository,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlThreadRepository {
    repository: GraphqlThreadPullRequestRepository,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlThreadPullRequestRepository {
    pull_request: GraphqlThreadPullRequest,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlThreadPullRequest {
    review_threads: GraphqlThreadConnection,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlThreadConnection {
    nodes: Vec<GraphqlThreadNode>,
    page_info: GraphqlPageInfo,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlThreadNode {
    id: String,
    is_resolved: bool,
    is_outdated: bool,
    path: String,
    diff_side: String,
    line: Option<u64>,
    original_line: Option<u64>,
    start_line: Option<u64>,
    start_diff_side: Option<String>,
    comments: GraphqlThreadCommentConnection,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlThreadCommentConnection {
    nodes: Vec<GraphqlThreadComment>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlThreadComment {
    database_id: u64,
    reply_to: Option<GraphqlReplyTo>,
    body: String,
    author: Option<GithubViewer>,
    created_at: Option<String>,
    updated_at: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlReplyTo {
    database_id: u64,
}

impl From<GraphqlThreadNode> for GithubThread {
    fn from(thread: GraphqlThreadNode) -> Self {
        let root_id = thread.comments.nodes.first().map(|comment| comment.database_id.to_string());
        let state = if thread.is_outdated { "outdated" } else { "submitted" };
        let path = thread.path;
        let side = thread.diff_side;
        let start_side = thread.start_diff_side;
        let line = thread.line.or(thread.original_line).unwrap_or(0);
        let start_line = thread.start_line;
        Self {
            id: thread.id,
            parent_id: root_id,
            resolved: thread.is_resolved,
            outdated: thread.is_outdated,
            comments: thread.comments.nodes.into_iter().map(|comment| GithubExistingComment {
                id: comment.database_id.to_string(),
                parent_id: Some(comment.reply_to.map(|reply| reply.database_id.to_string()).unwrap_or_else(|| comment.database_id.to_string())),
                path: path.clone(),
                body: comment.body,
                side: side.clone(),
                line,
                start_line,
                start_side: start_side.clone(),
                state: state.to_string(),
                author: comment.author.map(|author| author.login),
                created_at: comment.created_at,
                updated_at: comment.updated_at,
            }).collect(),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlFileResponse {
    data: GraphqlRepository,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlRepository {
    repository: GraphqlPullRequestRepository,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlPullRequestRepository {
    pull_request: GraphqlPullRequest,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlPullRequest {
    files: GraphqlFileConnection,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlFileConnection {
    nodes: Vec<GraphqlFileNode>,
    page_info: GraphqlPageInfo,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlPageInfo {
    has_next_page: bool,
    end_cursor: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphqlFileNode {
    path: String,
    change_type: String,
    additions: u64,
    deletions: u64,
    patch: Option<String>,
}

impl From<GraphqlFileNode> for GithubFile {
    fn from(file: GraphqlFileNode) -> Self {
        Self {
            path: file.path,
            status: file.change_type.to_lowercase(),
            old_path: None,
            additions: file.additions,
            deletions: file.deletions,
            patch: file.patch,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubReviewSubmission {
    pub body: String,
    pub event: String,
    pub commit_id: String,
    #[serde(default)]
    pub comments: Vec<GithubReviewComment>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubReviewComment {
    pub path: String,
    pub body: String,
    pub side: String,
    pub line: u64,
    pub start_line: Option<u64>,
    pub start_side: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubSubmissionResult {
    pub id: String,
    pub url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CreatedReview {
    id: u64,
    html_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct PrReviewComment {
    id: u64,
    path: String,
    body: String,
    user: Option<Author>,
    side: Option<String>,
    line: Option<u64>,
    original_line: Option<u64>,
    start_line: Option<u64>,
    original_start_line: Option<u64>,
    start_side: Option<String>,
    created_at: Option<String>,
    updated_at: Option<String>,
    in_reply_to_id: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PrView {
    number: u64,
    title: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    author: Option<Author>,
    head_ref_name: String,
    head_ref_oid: String,
    base_ref_name: String,
    url: String,
}

#[derive(Debug, Deserialize)]
struct Author {
    #[serde(default)]
    login: String,
}

#[derive(Debug, Deserialize)]
struct PrFile {
    filename: String,
    status: String,
    #[serde(default)]
    previous_filename: Option<String>,
    #[serde(default)]
    additions: u64,
    #[serde(default)]
    deletions: u64,
    #[serde(default)]
    patch: Option<String>,
}

/// Load every GitHub review-thread page without truncating large conversations.
pub fn load_github_threads(repo: &str, number: u64) -> Result<Vec<GithubThread>, String> {
    validate_target(repo, number)?;
    let mut threads = Vec::new();
    let mut cursor = None;
    loop {
        let page = load_github_thread_page(repo, number, cursor.as_deref())?;
        threads.extend(page.threads);
        if !page.has_next_page {
            return Ok(threads);
        }
        cursor = Some(page.next_cursor.ok_or_else(|| "GitHub omitted the next thread-page cursor".to_string())?);
    }
}

struct GithubThreadPage {
    threads: Vec<GithubThread>,
    next_cursor: Option<String>,
    has_next_page: bool,
}

fn load_github_thread_page(repo: &str, number: u64, cursor: Option<&str>) -> Result<GithubThreadPage, String> {
    let raw = run_gh(&thread_page_args(repo, number, cursor))?;
    parse_github_thread_page(&raw)
}

fn parse_github_thread_page(raw: &str) -> Result<GithubThreadPage, String> {
    let response: GraphqlThreadResponse = serde_json::from_str(raw)
        .map_err(|error| format!("invalid gh review-thread response: {error}"))?;
    let connection = response.data.repository.pull_request.review_threads;
    Ok(GithubThreadPage {
        threads: connection.nodes.into_iter().map(GithubThread::from).collect(),
        next_cursor: connection.page_info.end_cursor,
        has_next_page: connection.page_info.has_next_page,
    })
}

fn thread_page_args(repo: &str, number: u64, cursor: Option<&str>) -> Vec<String> {
    let (owner, name) = repo.split_once('/').expect("validated repository");
    let query = "query($owner:String!,$name:String!,$number:Int!,$endCursor:String) { repository(owner:$owner,name:$name) { pullRequest(number:$number) { reviewThreads(first:100,after:$endCursor) { pageInfo { hasNextPage endCursor } nodes { id isResolved isOutdated path diffSide line originalLine startLine startDiffSide comments(first:100) { nodes { databaseId replyTo { databaseId } body author { login } createdAt updatedAt } } } } } } }";
    let mut args = vec![
        "api".into(), "graphql".into(), "-f".into(), format!("query={query}"),
        "-F".into(), format!("owner={owner}"), "-F".into(), format!("name={name}"),
        "-F".into(), format!("number={number}"),
    ];
    if let Some(cursor) = cursor {
        args.push("-f".into());
        args.push(format!("endCursor={cursor}"));
    }
    args
}

/// Load a pull request and its changed files through the local `gh` CLI.
/// Synchronous and read-only; wrap in `tauri::async_runtime::spawn_blocking`
/// when exposing it as an async Tauri command.
pub fn load_github_review(repo: &str, number: u64) -> Result<GithubReview, String> {
    validate_target(repo, number)?;

    let pr_raw = run_gh(&pr_view_args(repo, number))?;
    let pr = parse_pr_view(&pr_raw)?;

    let files = load_github_file_metadata(repo, number)?;
    let comments_raw = run_gh(&pr_review_comments_args(repo, number))?;
    let comments = parse_pr_review_comments(&comments_raw)?;
    let threads = load_github_threads(repo, number)?;
    let viewer_raw = run_gh(&["api".into(), "user".into()])?;
    let viewer: GithubViewer = serde_json::from_str(&viewer_raw)
        .map_err(|error| format!("invalid gh user response: {error}"))?;

    Ok(GithubReview {
        repo: repo.to_string(),
        number: pr.number,
        title: pr.title,
        body: pr.body,
        author: pr.author.map(|author| author.login).unwrap_or_default(),
        head_ref: pr.head_ref_name,
        head_sha: pr.head_ref_oid,
        base_ref: pr.base_ref_name,
        url: pr.url,
        files,
        comments,
        threads,
        viewer: viewer.login,
    })
}

fn validate_target(repo: &str, number: u64) -> Result<(), String> {
    if number == 0 {
        return Err("Pull request number must be greater than zero.".into());
    }
    let invalid_part = |part: &str| {
        part.is_empty()
            || part.starts_with('-')
            || part == "."
            || part == ".."
            || part.chars().any(|c| c.is_whitespace() || c.is_control())
    };
    match repo.split_once('/') {
        Some((owner, name))
            if !invalid_part(owner) && !name.contains('/') && !invalid_part(name) =>
        {
            Ok(())
        }
        _ => Err(format!("Invalid repository '{repo}'. Expected owner/name.")),
    }
}

fn pr_view_args(repo: &str, number: u64) -> Vec<String> {
    [
        "pr",
        "view",
        &number.to_string(),
        "--repo",
        repo,
        "--json",
        "number,title,body,author,headRefName,headRefOid,baseRefName,url",
    ]
    .into_iter()
    .map(str::to_owned)
    .collect()
}

fn load_github_file_metadata(repo: &str, number: u64) -> Result<Vec<GithubFile>, String> {
    let mut files = Vec::new();
    let mut cursor = None;
    loop {
        let page = load_github_file_page(repo, number, cursor.as_deref())?;
        files.extend(page.files);
        if !page.has_next_page {
            return Ok(files);
        }
        cursor = Some(page.next_cursor.ok_or_else(|| "GitHub omitted the next file-page cursor".to_string())?);
    }
}

/// Load one 100-file page with patches. The frontend scans only until it finds the selected file.
pub fn load_github_patch_page(
    repo: &str,
    number: u64,
    cursor: Option<&str>,
) -> Result<GithubFilePage, String> {
    validate_target(repo, number)?;
    let page_number = cursor.unwrap_or("1").parse::<u64>()
        .map_err(|_| format!("Invalid GitHub file-page cursor '{cursor:?}'"))?;
    if page_number == 0 {
        return Err("GitHub file pages start at 1".into());
    }
    let raw = run_gh(&[
        "api".into(),
        format!("repos/{repo}/pulls/{number}/files?per_page=100&page={page_number}"),
    ])?;
    parse_pr_patch_page(&raw, page_number)
}

fn load_github_file_page(
    repo: &str,
    number: u64,
    cursor: Option<&str>,
) -> Result<GithubFilePage, String> {
    validate_target(repo, number)?;
    let raw = run_gh(&pr_file_page_args(repo, number, cursor))?;
    parse_github_file_page(&raw)
}

fn parse_github_file_page(raw: &str) -> Result<GithubFilePage, String> {
    let response: GraphqlFileResponse = serde_json::from_str(raw)
        .map_err(|error| format!("invalid gh pull-request file-page response: {error}"))?;
    let connection = response.data.repository.pull_request.files;
    Ok(GithubFilePage {
        files: connection.nodes.into_iter().map(GithubFile::from).collect(),
        next_cursor: connection.page_info.end_cursor,
        has_next_page: connection.page_info.has_next_page,
    })
}

fn pr_file_page_args(repo: &str, number: u64, cursor: Option<&str>) -> Vec<String> {
    let (owner, name) = repo.split_once('/').expect("validated repository");
    let query = "query($owner:String!,$name:String!,$number:Int!,$endCursor:String) { repository(owner:$owner,name:$name) { pullRequest(number:$number) { files(first:100,after:$endCursor) { pageInfo { hasNextPage endCursor } nodes { path changeType additions deletions } } } } }";
    let mut args = vec![
        "api".into(),
        "graphql".into(),
        "-f".into(),
        format!("query={query}"),
        "-F".into(),
        format!("owner={owner}"),
        "-F".into(),
        format!("name={name}"),
        "-F".into(),
        format!("number={number}"),
    ];
    if let Some(cursor) = cursor {
        args.extend(["-f".into(), format!("endCursor={cursor}")]);
    }
    args
}

#[cfg(test)]
fn pr_files_args(repo: &str, number: u64) -> Vec<String> {
    vec![
        "api".into(),
        format!("repos/{repo}/pulls/{number}/files"),
        "--paginate".into(),
        "--slurp".into(),
    ]
}

fn pr_review_comments_args(repo: &str, number: u64) -> Vec<String> {
    vec![
        "api".into(),
        format!("repos/{repo}/pulls/{number}/comments"),
        "--paginate".into(),
        "--slurp".into(),
    ]
}

/// Create a GitHub pull-request review with optional inline comments.
pub fn submit_github_review(
    repo: &str,
    number: u64,
    submission: GithubReviewSubmission,
) -> Result<GithubSubmissionResult, String> {
    let payload = submission_payload(repo, number, &submission)?;
    let args = vec![
        "api".into(),
        "--method".into(),
        "POST".into(),
        format!("repos/{repo}/pulls/{number}/reviews"),
        "--input".into(),
        "-".into(),
    ];
    let raw = run_gh_request(&args, Some(&payload.to_string()))?;
    let created: CreatedReview = serde_json::from_str(&raw)
        .map_err(|error| format!("invalid gh review submission response: {error}"))?;
    Ok(GithubSubmissionResult {
        id: created.id.to_string(),
        url: created.html_url,
    })
}

fn submission_payload(
    repo: &str,
    number: u64,
    submission: &GithubReviewSubmission,
) -> Result<serde_json::Value, String> {
    validate_target(repo, number)?;
    let event = match submission.event.as_str() {
        "comment" => "COMMENT",
        "approve" => "APPROVE",
        "request-changes" => "REQUEST_CHANGES",
        _ => return Err(format!("Unsupported review event '{}'.", submission.event)),
    };
    if submission.commit_id.trim().is_empty() {
        return Err("The reviewed head SHA is missing. Reload the pull request.".into());
    }
    if event == "COMMENT" && submission.body.trim().is_empty() && submission.comments.is_empty() {
        return Err("Add a review summary or at least one comment.".into());
    }
    if event == "REQUEST_CHANGES" && submission.body.trim().is_empty() {
        return Err("Add a review summary when requesting changes.".into());
    }
    let mut comments = Vec::with_capacity(submission.comments.len());
    for comment in &submission.comments {
        if comment.path.is_empty() || comment.body.trim().is_empty() || comment.line == 0 {
            return Err("Each review comment needs a path, body, and valid line.".into());
        }
        if comment.side != "LEFT" && comment.side != "RIGHT" {
            return Err(format!("Unsupported review side '{}'.", comment.side));
        }
        if let Some(start_side) = &comment.start_side {
            if start_side != &comment.side {
                return Err("Multi-line comments must stay on one diff side.".into());
            }
        }
        let mut value = serde_json::json!({
            "path": comment.path,
            "body": comment.body,
            "side": comment.side,
            "line": comment.line,
        });
        if let Some(start_line) = comment.start_line {
            if start_line == 0 || start_line >= comment.line {
                return Err("A comment range must start before its ending line.".into());
            }
            value["start_line"] = serde_json::json!(start_line);
            value["start_side"] =
                serde_json::json!(comment.start_side.as_deref().unwrap_or(&comment.side));
        }
        comments.push(value);
    }
    Ok(serde_json::json!({
        "commit_id": submission.commit_id,
        "body": submission.body,
        "event": event,
        "comments": comments,
    }))
}

fn find_gh() -> Result<PathBuf, String> {
    if let Ok(path) = std::env::var("GH_PATH") {
        return Ok(PathBuf::from(path));
    }
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            let candidate = dir.join("gh");
            if candidate.is_file() {
                return Ok(candidate);
            }
        }
    }
    for path in ["/opt/homebrew/bin/gh", "/usr/local/bin/gh"] {
        let candidate = PathBuf::from(path);
        if candidate.is_file() {
            return Ok(candidate);
        }
    }
    Err("GitHub CLI not found. Install gh from https://cli.github.com".into())
}

fn run_gh(args: &[String]) -> Result<String, String> {
    run_gh_request(args, None)
}

fn run_gh_request(args: &[String], input: Option<&str>) -> Result<String, String> {
    let gh = find_gh()?;
    let path = std::env::var("PATH").unwrap_or_default();
    let path = format!("/opt/homebrew/bin:/usr/local/bin:{path}");
    let mut child = Command::new(gh)
        .args(args)
        .env("PATH", path)
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("failed to run gh: {error}"))?;
    if let Some(input) = input {
        child
            .stdin
            .take()
            .unwrap()
            .write_all(input.as_bytes())
            .map_err(|error| format!("failed to write gh request: {error}"))?;
    }
    let output = child
        .wait_with_output()
        .map_err(|error| format!("failed to wait for gh: {error}"))?;
    finish_gh_output(output)
}

fn finish_gh_output(output: Output) -> Result<String, String> {
    if !output.status.success() {
        let error = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if error.is_empty() {
            format!("gh exited with {}", output.status)
        } else {
            error
        });
    }
    String::from_utf8(output.stdout).map_err(|_| "gh returned invalid UTF-8".into())
}

fn parse_pr_view(raw: &str) -> Result<PrView, String> {
    serde_json::from_str(raw).map_err(|error| format!("invalid gh pr view response: {error}"))
}

fn parse_pr_patch_page(raw: &str, page_number: u64) -> Result<GithubFilePage, String> {
    let page: Vec<PrFile> = serde_json::from_str(raw)
        .map_err(|error| format!("invalid gh pull-request patch-page response: {error}"))?;
    let has_next_page = page.len() == 100;
    Ok(GithubFilePage {
        files: page.into_iter().map(|file| GithubFile {
            path: file.filename,
            status: map_file_status(&file.status).to_string(),
            old_path: file.previous_filename,
            additions: file.additions,
            deletions: file.deletions,
            patch: file.patch,
        }).collect(),
        next_cursor: has_next_page.then_some((page_number + 1).to_string()),
        has_next_page,
    })
}

#[cfg(test)]
fn parse_pr_files(raw: &str) -> Result<Vec<GithubFile>, String> {
    let pages: Vec<Vec<PrFile>> = serde_json::from_str(raw)
        .map_err(|error| format!("invalid gh pr files response: {error}"))?;
    Ok(pages
        .into_iter()
        .flatten()
        .map(|file| GithubFile {
            path: file.filename,
            status: map_file_status(&file.status).to_string(),
            old_path: file.previous_filename,
            additions: file.additions,
            deletions: file.deletions,
            patch: file.patch,
        })
        .collect())
}

fn parse_pr_review_comments(raw: &str) -> Result<Vec<GithubExistingComment>, String> {
    let pages: Vec<Vec<PrReviewComment>> = serde_json::from_str(raw)
        .map_err(|error| format!("invalid gh review comments response: {error}"))?;
    Ok(pages
        .into_iter()
        .flatten()
        .filter_map(|comment| {
            let line = comment.line.or(comment.original_line)?;
            let side = comment.side?;
            if side != "LEFT" && side != "RIGHT" {
                return None;
            }
            Some(GithubExistingComment {
                id: comment.id.to_string(),
                path: comment.path,
                body: comment.body,
                side,
                line,
                start_line: comment.start_line.or(comment.original_start_line),
                start_side: comment.start_side,
                state: if comment.line.is_some() {
                    "submitted"
                } else {
                    "outdated"
                }
                .into(),
                author: comment.user.map(|user| user.login),
                created_at: comment.created_at,
                updated_at: comment.updated_at,
                parent_id: comment.in_reply_to_id.map(|id| id.to_string()),
            })
        })
        .collect())
}

fn map_file_status(status: &str) -> &'static str {
    match status {
        "added" => "added",
        "deleted" => "deleted",
        "renamed" => "renamed",
        "copied" => "copied",
        "changed" | "type-changed" => "type-changed",
        _ => "modified",
    }
}

fn reply_review_comment(repo: &str, number: u64, comment_id: u64, body: &str) -> Result<(), String> {
    validate_target(repo, number)?;
    if comment_id == 0 {
        return Err("GitHub comment ID must be greater than zero.".into());
    }
    let payload = serde_json::to_string(&serde_json::json!({ "body": body }))
        .map_err(|error| format!("Could not encode GitHub reply: {error}"))?;
    run_gh_request(&[
        "api".into(),
        "--method".into(),
        "POST".into(),
        format!("repos/{repo}/pulls/{number}/comments/{comment_id}/replies"),
        "--input".into(),
        "-".into(),
    ], Some(&payload))?;
    Ok(())
}

pub fn reply_github_thread(repo: &str, number: u64, thread_id: &str, body: &str) -> Result<GithubThread, String> {
    validate_target(repo, number)?;
    if body.trim().is_empty() {
        return Err("Reply body cannot be empty.".into());
    }
    let threads = load_github_threads(repo, number)?;
    let thread = threads.iter().find(|thread| thread.id == thread_id)
        .ok_or_else(|| "GitHub review thread was not found.".to_string())?;
    let comment = thread.comments.last().ok_or_else(|| "Review thread has no replyable comment.".to_string())?;
    let comment_id = comment.id.parse::<u64>().map_err(|_| "Invalid reply comment ID".to_string())?;
    reply_review_comment(repo, number, comment_id, body)?;
    load_github_threads(repo, number)?.into_iter().find(|thread| thread.id == thread_id)
        .ok_or_else(|| "Reply was created but the refreshed thread was not found.".to_string())
}

pub fn update_github_comment(repo: &str, comment_id: u64, body: &str) -> Result<(), String> {
    validate_target(repo, 1)?;
    if comment_id == 0 {
        return Err("GitHub comment ID must be greater than zero.".into());
    }
    if body.trim().is_empty() {
        return Err("Comment body cannot be empty.".into());
    }
    let payload = serde_json::to_string(&serde_json::json!({ "body": body }))
        .map_err(|error| format!("Could not encode GitHub comment: {error}"))?;
    let args = vec![
        "api".into(),
        "--method".into(),
        "PATCH".into(),
        format!("repos/{repo}/pulls/comments/{comment_id}"),
        "--input".into(),
        "-".into(),
    ];
    run_gh_request(&args, Some(&payload))?;
    Ok(())
}

pub fn delete_github_comment(repo: &str, comment_id: u64) -> Result<(), String> {
    validate_target(repo, 1)?;
    if comment_id == 0 {
        return Err("GitHub comment ID must be greater than zero.".into());
    }
    run_gh(&[
        "api".into(),
        "--method".into(),
        "DELETE".into(),
        format!("repos/{repo}/pulls/comments/{comment_id}"),
    ])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_graphql_file_pages_under_pull_request() {
        let page = parse_github_file_page(r#"{
            "data": { "repository": { "pullRequest": { "files": {
                "pageInfo": { "hasNextPage": true, "endCursor": "cursor-2" },
                "nodes": [{ "path": "src/lib.rs", "changeType": "MODIFIED", "additions": 4, "deletions": 2 }]
            } } } }
        }"#).unwrap();
        assert_eq!(page.files.len(), 1);
        assert_eq!(page.files[0].path, "src/lib.rs");
        assert_eq!(page.files[0].status, "modified");
        assert_eq!(page.files[0].patch, None);
        assert_eq!(page.next_cursor.as_deref(), Some("cursor-2"));
        assert!(page.has_next_page);
    }

    #[test]
    fn validates_repo_and_number() {
        for repo in ["quak/db", "owner/repo.name", "owner-1/repo_2"] {
            assert!(validate_target(repo, 1).is_ok(), "{repo}");
        }
        for repo in [
            "",
            "owner",
            "owner/",
            "/name",
            "a/b/c",
            "owner /name",
            "owner/name ",
            "owner\nname/repo",
            "-owner/name",
            "owner/-name",
            "../name",
            "owner/..",
        ] {
            assert!(validate_target(repo, 1).is_err(), "{repo}");
        }
        assert!(validate_target("quak/db", 0).is_err());
        assert!(load_github_review("not-a-repo", 1).is_err());
        assert!(load_github_review("quak/db", 0).is_err());
    }

    #[test]
    fn builds_read_only_gh_arguments() {
        assert_eq!(
            pr_view_args("quak/db", 42),
            vec![
                "pr",
                "view",
                "42",
                "--repo",
                "quak/db",
                "--json",
                "number,title,body,author,headRefName,headRefOid,baseRefName,url",
            ]
        );
        assert_eq!(
            pr_files_args("quak/db", 42),
            vec![
                "api",
                "repos/quak/db/pulls/42/files",
                "--paginate",
                "--slurp",
            ]
        );
        assert_eq!(
            pr_review_comments_args("quak/db", 42),
            vec![
                "api",
                "repos/quak/db/pulls/42/comments",
                "--paginate",
                "--slurp"
            ]
        );
    }

    #[test]
    fn parses_pr_view_fixture() {
        let raw = r###"{
            "number": 128,
            "title": "Add read-only review session loader",
            "body": "## Summary\n\n- Uses `gh` CLI\n\n```rust\nlet x = 1;\n```",
            "author": { "login": "octocat" },
            "headRefName": "feat/review-loader",
            "headRefOid": "0123456789abcdef0123456789abcdef01234567",
            "baseRefName": "main",
            "url": "https://github.com/quak/db/pull/128"
        }"###;
        let pr = parse_pr_view(raw).unwrap();
        assert_eq!(pr.number, 128);
        assert_eq!(pr.title, "Add read-only review session loader");
        assert_eq!(
            pr.body,
            "## Summary\n\n- Uses `gh` CLI\n\n```rust\nlet x = 1;\n```"
        );
        assert_eq!(pr.author.unwrap().login, "octocat");
        assert_eq!(pr.head_ref_name, "feat/review-loader");
        assert_eq!(pr.base_ref_name, "main");
        assert_eq!(pr.url, "https://github.com/quak/db/pull/128");

        let ghost = parse_pr_view(
            r#"{"number":1,"title":"t","body":"","author":null,"headRefName":"h","headRefOid":"abc123","baseRefName":"main","url":"u"}"#,
        )
        .unwrap();
        assert!(ghost.author.is_none());
        assert!(ghost.body.is_empty());

        assert!(parse_pr_view("not json").is_err());
        assert!(parse_pr_view(r#"{"number":"128"}"#).is_err());
    }

    #[test]
    fn parses_slurped_files_and_preserves_patch_verbatim() {
        let raw = r#"[
            [
                {
                    "filename": "src/new.rs",
                    "status": "added",
                    "additions": 3,
                    "deletions": 0,
                    "patch": "@@ -0,0 +1,3 @@\n+fn main() {\n+    println!(\"hi\");\n+}\n\\ No newline at end of file"
                },
                {
                    "filename": "assets/logo.png",
                    "status": "added",
                    "additions": 0,
                    "deletions": 0
                },
                {
                    "filename": "src/old_name.rs",
                    "status": "renamed",
                    "previous_filename": "src/before_name.rs",
                    "additions": 1,
                    "deletions": 1,
                    "patch": null
                }
            ],
            [
                {
                    "filename": "docs/guide.md",
                    "status": "modified",
                    "additions": 1,
                    "deletions": 1,
                    "patch": "@@ -1 +1 @@\n-old  \n+new\n"
                },
                {
                    "filename": "src/removed.rs",
                    "status": "deleted",
                    "additions": 0,
                    "deletions": 12
                },
                {
                    "filename": "scripts/copy.sh",
                    "status": "copied",
                    "previous_filename": "scripts/original.sh",
                    "additions": 2,
                    "deletions": 0,
                    "patch": "@@ -1 +1,3 @@\n #!/bin/sh\n+echo copied\n"
                },
                {
                    "filename": "bin/tool",
                    "status": "changed",
                    "additions": 1,
                    "deletions": 1,
                    "patch": "@@ -1 +1 @@\n-old\n+new"
                },
                {
                    "filename": "vendor/generated.rs",
                    "status": "unchanged",
                    "additions": 0,
                    "deletions": 0
                }
            ]
        ]"#;
        let files = parse_pr_files(raw).unwrap();
        assert_eq!(files.len(), 8);

        assert_eq!(files[0].path, "src/new.rs");
        assert_eq!(files[0].status, "added");
        assert_eq!(
            files[0].patch.as_deref(),
            Some("@@ -0,0 +1,3 @@\n+fn main() {\n+    println!(\"hi\");\n+}\n\\ No newline at end of file")
        );

        assert_eq!(files[1].path, "assets/logo.png");
        assert_eq!(files[1].patch, None);

        assert_eq!(files[2].status, "renamed");
        assert_eq!(files[2].old_path.as_deref(), Some("src/before_name.rs"));
        assert_eq!(files[2].patch, None);

        assert_eq!(files[3].path, "docs/guide.md");
        assert_eq!(
            files[3].patch.as_deref(),
            Some("@@ -1 +1 @@\n-old  \n+new\n")
        );

        assert_eq!(files[4].path, "src/removed.rs");
        assert_eq!(files[4].status, "deleted");
        assert_eq!(files[4].old_path, None);
        assert_eq!(files[4].patch, None);

        assert_eq!(files[5].status, "copied");
        assert_eq!(files[5].old_path.as_deref(), Some("scripts/original.sh"));

        assert_eq!(files[6].path, "bin/tool");
        assert_eq!(files[6].status, "type-changed");
        assert_eq!(files[7].path, "vendor/generated.rs");
        assert_eq!(files[7].status, "modified");
    }

    #[test]
    fn builds_graphql_metadata_pages_without_patch_payloads() {
        let args = pr_file_page_args("quak/db", 7, Some("cursor-2"));
        let joined = args.join(" ");
        assert!(joined.contains("path changeType additions deletions"));
        assert!(joined.contains("endCursor=cursor-2"));
        assert!(!joined.contains("patch"));
        assert!(!joined.contains("previousFilename"));
    }

    #[test]
    fn parses_rest_patch_pages_and_rename_metadata() {
        let page = parse_pr_patch_page(r#"[{"filename":"src/new.rs","previous_filename":"src/old.rs","status":"renamed","additions":2,"deletions":1,"patch":"@@ -1 +1 @@\n-old\n+new"}]"#, 3).unwrap();
        assert_eq!(page.files.len(), 1);
        assert!(!page.has_next_page);
        assert_eq!(page.next_cursor, None);
        assert_eq!(page.files[0].old_path.as_deref(), Some("src/old.rs"));
        assert_eq!(page.files[0].patch.as_deref(), Some("@@ -1 +1 @@\n-old\n+new"));

        let full = format!("[{}]", (0..100).map(|index| format!(r#"{{"filename":"file-{index}.rs","status":"modified","additions":1,"deletions":0}}"#)).collect::<Vec<_>>().join(","));
        let page = parse_pr_patch_page(&full, 3).unwrap();
        assert!(page.has_next_page);
        assert_eq!(page.next_cursor.as_deref(), Some("4"));
    }

    #[test]
    fn handles_empty_and_invalid_slurped_pages() {
        assert!(parse_pr_files("[]").unwrap().is_empty());
        assert!(parse_pr_files("[[]]").unwrap().is_empty());
        assert!(parse_pr_files("[[], []]").unwrap().is_empty());
        assert!(parse_pr_files("{}").is_err());
        assert!(parse_pr_files("[[{\"filename\": 1}]]").is_err());
    }

    #[test]
    fn parses_nested_review_threads_and_reply_metadata() {
        let args = thread_page_args("cli/cli", 1, None);
        let query = args.iter().find(|arg| arg.starts_with("query=")).unwrap();
        assert!(query.contains("replyTo { databaseId }"));
        assert!(query.contains("diffSide"));
        assert!(!query.contains("inReplyToId"));
        assert!(!query.contains("startSide"));
        let page = parse_github_thread_page(r#"{
            "data": { "repository": { "pullRequest": { "reviewThreads": {
                "pageInfo": { "hasNextPage": false, "endCursor": null },
                "nodes": [{ "id": "thread-1", "isResolved": false, "isOutdated": true, "path": "src/a.ts", "diffSide": "RIGHT", "line": 2, "originalLine": 2, "startLine": null, "startDiffSide": null, "comments": { "nodes": [
                    { "databaseId": 10, "replyTo": null, "body": "Root", "author": { "login": "ada" }, "createdAt": "2026-01-01", "updatedAt": "2026-01-01" },
                    { "databaseId": 11, "replyTo": { "databaseId": 10 }, "body": "Reply", "author": { "login": "bob" }, "createdAt": "2026-01-02", "updatedAt": "2026-01-02" }
                ] } }]
            } } } }
        }"#).unwrap();
        assert_eq!(page.threads.len(), 1);
        assert!(page.threads[0].outdated);
        assert_eq!(page.threads[0].parent_id.as_deref(), Some("10"));
        assert_eq!(page.threads[0].comments[1].parent_id.as_deref(), Some("10"));
        assert_eq!(page.threads[0].comments[1].state, "outdated");
        assert_eq!(page.threads[0].comments[1].path, "src/a.ts");
        assert_eq!(page.threads[0].comments[1].side, "RIGHT");
        assert_eq!(page.threads[0].comments[1].line, 2);
    }

    #[test]
    fn serializes_camel_case_review_contract() {
        let review = GithubReview {
            repo: "quak/db".into(),
            number: 7,
            title: "Review".into(),
            body: String::new(),
            author: "octocat".into(),
            head_ref: "feat".into(),
            head_sha: "0123456789abcdef".into(),
            base_ref: "main".into(),
            url: "https://github.com/quak/db/pull/7".into(),
            files: vec![GithubFile {
                path: "new.rs".into(),
                status: "renamed".into(),
                old_path: Some("old.rs".into()),
                additions: 1,
                deletions: 0,
                patch: None,
            }],
            comments: vec![],
            threads: vec![],
            viewer: "octocat".into(),
        };
        let value = serde_json::to_value(&review).unwrap();
        assert_eq!(value["headRef"], "feat");
        assert_eq!(value["viewer"], "octocat");
        assert_eq!(value["headSha"], "0123456789abcdef");
        assert_eq!(value["baseRef"], "main");
        assert_eq!(value["files"][0]["oldPath"], "old.rs");
        assert_eq!(value["files"][0]["patch"], serde_json::Value::Null);
        let decoded: GithubReview = serde_json::from_value(value).unwrap();
        assert_eq!(decoded, review);

        let minimal: GithubFile =
            serde_json::from_str(r#"{"path":"a.rs","status":"added","additions":1,"deletions":0}"#)
                .unwrap();
        assert_eq!(minimal.old_path, None);
        assert_eq!(minimal.patch, None);
    }

    #[test]
    fn parses_submitted_and_outdated_review_comments() {
        let comments = parse_pr_review_comments(r#"[[
            {"id":1,"path":"a.ts","body":"Current","user":{"login":"octocat"},"side":"RIGHT","line":8,"original_line":8,"start_line":4,"start_side":"RIGHT","created_at":"2026-01-01T00:00:00Z"},
            {"id":2,"path":"a.ts","body":"Outdated","user":null,"side":"LEFT","line":null,"original_line":3,"original_start_line":2}
        ]]"#).unwrap();
        assert_eq!(comments.len(), 2);
        assert_eq!(comments[0].state, "submitted");
        assert_eq!(comments[0].line, 8);
        assert_eq!(comments[0].start_line, Some(4));
        assert_eq!(comments[0].author.as_deref(), Some("octocat"));
        assert_eq!(comments[1].state, "outdated");
        assert_eq!(comments[1].line, 3);
        assert_eq!(comments[1].start_line, Some(2));
    }

    #[test]
    fn builds_review_submission_payload_with_inline_ranges() {
        let submission = GithubReviewSubmission {
            body: "Please update this.".into(),
            event: "request-changes".into(),
            commit_id: "abc123".into(),
            comments: vec![GithubReviewComment {
                path: "src/App.tsx".into(),
                body: "Keep this bounded.".into(),
                side: "RIGHT".into(),
                line: 12,
                start_line: Some(8),
                start_side: Some("RIGHT".into()),
            }],
        };
        let payload = submission_payload("quak/db", 7, &submission).unwrap();
        assert_eq!(payload["commit_id"], "abc123");
        assert_eq!(payload["event"], "REQUEST_CHANGES");
        assert_eq!(payload["comments"][0]["path"], "src/App.tsx");
        assert_eq!(payload["comments"][0]["line"], 12);
        assert_eq!(payload["comments"][0]["start_line"], 8);
        assert_eq!(payload["comments"][0]["start_side"], "RIGHT");
        assert!(payload["comments"][0].get("startSide").is_none());
    }

    #[test]
    fn rejects_empty_or_invalid_review_submissions() {
        let empty = GithubReviewSubmission {
            body: String::new(),
            event: "comment".into(),
            commit_id: "abc123".into(),
            comments: vec![],
        };
        assert!(submission_payload("quak/db", 7, &empty).is_err());
        let missing_summary = GithubReviewSubmission {
            event: "request-changes".into(),
            ..empty
        };
        assert!(submission_payload("quak/db", 7, &missing_summary).is_err());
        let cross_side = GithubReviewSubmission {
            body: String::new(),
            event: "comment".into(),
            commit_id: "abc123".into(),
            comments: vec![GithubReviewComment {
                path: "a.ts".into(),
                body: "note".into(),
                side: "RIGHT".into(),
                line: 4,
                start_line: Some(2),
                start_side: Some("LEFT".into()),
            }],
        };
        assert!(submission_payload("quak/db", 7, &cross_side).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn reports_gh_stderr_and_exit_failures() {
        use std::os::unix::process::ExitStatusExt;

        let failed = Output {
            status: std::process::ExitStatus::from_raw(1 << 8),
            stdout: Vec::new(),
            stderr: b"gh: Not Found (HTTP 404)\n".to_vec(),
        };
        assert_eq!(
            finish_gh_output(failed),
            Err("gh: Not Found (HTTP 404)".to_string())
        );

        let silent = Output {
            status: std::process::ExitStatus::from_raw(2 << 8),
            stdout: Vec::new(),
            stderr: Vec::new(),
        };
        let error = finish_gh_output(silent).unwrap_err();
        assert!(error.starts_with("gh exited with"), "{error}");

        let invalid_utf8 = Output {
            status: std::process::ExitStatus::from_raw(0),
            stdout: vec![0xff, 0xfe],
            stderr: Vec::new(),
        };
        assert_eq!(
            finish_gh_output(invalid_utf8),
            Err("gh returned invalid UTF-8".to_string())
        );

        let ok = Output {
            status: std::process::ExitStatus::from_raw(0),
            stdout: b"{\"number\":1}".to_vec(),
            stderr: Vec::new(),
        };
        assert_eq!(finish_gh_output(ok).unwrap(), "{\"number\":1}");
    }
}
