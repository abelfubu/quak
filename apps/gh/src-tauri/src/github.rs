use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;

#[derive(Default)]
pub struct DetailCache(pub tokio::sync::Mutex<HashMap<String, (String, serde_json::Value)>>);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequest {
    pub id: String,
    pub repo: String,
    pub number: u32,
    pub title: String,
    pub author: String,
    pub head_ref: String,
    pub base_ref: String,
    pub state: String,
    pub is_draft: bool,
    pub mergeable: String,
    pub merge_state_status: String,
    pub review_decision: String,
    pub unresolved_threads: u32,
    #[serde(default)]
    pub unresolved_thread_authors: Vec<String>,
    #[serde(default)]
    pub review_requested_at: Option<String>,
    pub additions: i64,
    pub deletions: i64,
    pub changed_files: i64,
    pub comments_count: u32,
    #[serde(default)]
    pub comments: Vec<String>,
    #[serde(default)]
    pub labels: Vec<String>,
    pub checks: String,
    #[serde(default)]
    pub check_counts: CheckCounts,
    #[serde(default)]
    pub approved_by: Vec<String>,
    #[serde(default)]
    pub changes_by: Vec<String>,
    #[serde(default)]
    pub requested_reviewers: Vec<String>,
    pub url: String,
    pub created_at: String,
    pub updated_at: String,
    pub body: String,
    pub section_ids: Vec<String>,
    #[serde(default)]
    pub merge_queue_position: Option<u32>,
    #[serde(default)]
    pub potential_commit_oid: Option<String>,
    #[serde(default)]
    pub head_repository_owner_login: Option<String>,
    #[serde(default)]
    pub inline_comments: Vec<InlineReviewComment>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InlineReviewComment {
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub database_id: Option<u64>,
    #[serde(default)]
    pub thread_id: Option<String>,
    pub path: String,
    #[serde(default)]
    pub line: Option<u32>,
    pub body: String,
    pub author: String,
}

#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize)]
pub struct CheckCounts {
    pub passed: u32,
    pub failed: u32,
    pub running: u32,
    pub cancelled: u32,
    pub total: u32,
}

#[derive(Debug, Serialize)]
pub struct SearchResult {
    pub prs: Vec<PullRequest>,
    pub sections: Vec<SectionResult>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionResult {
    pub id: String,
    pub label: String,
    pub count: usize,
    pub failed: bool,
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct BasicSearchResponse {
    data: Option<BasicSearchData>,
    errors: Option<Vec<serde_json::Value>>,
}
#[derive(Debug, Deserialize)]
struct BasicSearchData {
    search: BasicSearchDataNodes,
}
#[derive(Debug, Deserialize)]
struct BasicSearchDataNodes {
    nodes: Vec<Option<BasicPr>>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BasicPr {
    number: u32,
    title: String,
    url: String,
    state: String,
    #[serde(default)]
    is_draft: bool,
    created_at: String,
    updated_at: String,
    repository: Repository,
    #[serde(default)]
    author: Option<Author>,
    #[serde(default)]
    commits: Commits,
}

impl BasicPr {
    fn into_graph_pr(self) -> GraphPr {
        GraphPr {
            number: self.number,
            title: self.title,
            url: self.url,
            body: None,
            head_ref_name: String::new(),
            base_ref_name: String::new(),
            state: self.state,
            is_draft: self.is_draft,
            mergeable: None,
            merge_state_status: None,
            review_decision: None,
            created_at: self.created_at,
            updated_at: self.updated_at,
            additions: 0,
            deletions: 0,
            changed_files: 0,
            repository: self.repository,
            author: self.author,
            head_repository_owner: None,
            merge_queue_entry: None,
            potential_merge_commit: None,
            review_threads: ReviewThreads::default(),
            review_requests: ReviewRequests::default(),
            latest_opinionated_reviews: Reviews::default(),
            labels: Labels::default(),
            comments: Comments::default(),
            commits: self.commits,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphPr {
    number: u32,
    title: String,
    url: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    head_ref_name: String,
    #[serde(default)]
    base_ref_name: String,
    state: String,
    #[serde(default)]
    is_draft: bool,
    #[serde(default)]
    mergeable: Option<String>,
    #[serde(default)]
    merge_state_status: Option<String>,
    #[serde(default)]
    review_decision: Option<String>,
    created_at: String,
    updated_at: String,
    #[serde(default)]
    additions: i64,
    #[serde(default)]
    deletions: i64,
    #[serde(default)]
    changed_files: i64,
    repository: Repository,
    #[serde(default)]
    author: Option<Author>,
    #[serde(default)]
    head_repository_owner: Option<Author>,
    #[serde(default)]
    merge_queue_entry: Option<MergeQueueEntry>,
    #[serde(default)]
    potential_merge_commit: Option<MergeCommit>,
    #[serde(default)]
    review_threads: ReviewThreads,
    #[serde(default)]
    review_requests: ReviewRequests,
    #[serde(default)]
    latest_opinionated_reviews: Reviews,
    #[serde(default)]
    labels: Labels,
    #[serde(default)]
    comments: Comments,
    #[serde(default)]
    commits: Commits,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Repository {
    name_with_owner: String,
}
#[derive(Debug, Deserialize)]
struct Author {
    login: String,
}
#[derive(Debug, Deserialize)]
struct MergeQueueEntry {
    position: u32,
}
#[derive(Debug, Deserialize)]
struct MergeCommit {
    oid: String,
}
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReviewThreads {
    #[serde(default)]
    nodes: Vec<ThreadNode>,
}
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadNode {
    #[serde(default)]
    id: String,
    #[serde(default)]
    is_resolved: bool,
    #[serde(default)]
    path: String,
    #[serde(default)]
    line: Option<u32>,
    #[serde(default)]
    comments: ThreadComments,
}
#[derive(Debug, Default, Deserialize)]
struct ReviewRequests {
    #[serde(default)]
    nodes: Vec<ReviewRequestNode>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReviewRequestNode {
    requested_reviewer: Option<Reviewer>,
    #[serde(default)]
    created_at: Option<String>,
}
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadComments {
    #[serde(default)]
    nodes: Vec<ThreadComment>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadComment {
    #[serde(default)]
    id: String,
    #[serde(default)]
    database_id: Option<u64>,
    #[serde(default)]
    path: String,
    #[serde(default)]
    line: Option<u32>,
    #[serde(default)]
    body: String,
    #[serde(default)]
    author: Option<Author>,
}

#[derive(Debug, Deserialize)]
struct Reviewer {
    login: Option<String>,
    slug: Option<String>,
}
#[derive(Debug, Default, Deserialize)]
struct Reviews {
    #[serde(default)]
    nodes: Vec<ReviewNode>,
}
#[derive(Debug, Deserialize)]
struct ReviewNode {
    state: String,
    author: Option<Author>,
}
#[derive(Debug, Default, Deserialize)]
struct Labels {
    #[serde(default)]
    nodes: Vec<LabelNode>,
}
#[derive(Debug, Deserialize)]
struct LabelNode {
    name: String,
}
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Comments {
    #[serde(default)]
    total_count: u32,
    #[serde(default)]
    nodes: Vec<CommentNode>,
}
#[derive(Debug, Deserialize)]
struct CommentNode {
    body: String,
}
#[derive(Debug, Default, Deserialize)]
struct Commits {
    #[serde(default)]
    nodes: Vec<CommitNode>,
}
#[derive(Debug, Deserialize)]
struct CommitNode {
    commit: Commit,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Commit {
    #[serde(default)]
    status_check_rollup: Option<CheckRollup>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CheckRollup {
    #[serde(default)]
    state: Option<String>,
    #[serde(default)]
    contexts: Option<CheckContexts>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CheckContexts {
    #[serde(default)]
    check_run_counts_by_state: Vec<CheckStateCount>,
    #[serde(default)]
    status_context_counts_by_state: Vec<CheckStateCount>,
}
#[derive(Debug, Deserialize)]
struct CheckStateCount {
    state: String,
    count: u32,
}

fn check_counts(commit: Option<&CommitNode>) -> CheckCounts {
    let mut result = CheckCounts::default();
    let Some(contexts) = commit
        .and_then(|node| node.commit.status_check_rollup.as_ref())
        .and_then(|rollup| rollup.contexts.as_ref())
    else {
        return result;
    };
    for item in contexts
        .check_run_counts_by_state
        .iter()
        .chain(&contexts.status_context_counts_by_state)
    {
        if item.count == 0 {
            continue;
        }
        match item.state.as_str() {
            "SUCCESS" | "NEUTRAL" => result.passed += item.count,
            "FAILURE" | "TIMED_OUT" | "STARTUP_FAILURE" | "ACTION_REQUIRED" | "ERROR" => {
                result.failed += item.count
            }
            "CANCELLED" | "STALE" => {
                result.cancelled += item.count;
                continue;
            }
            "IN_PROGRESS" | "QUEUED" | "PENDING" | "WAITING" | "EXPECTED" | "REQUESTED" => {
                result.running += item.count
            }
            _ => continue,
        }
        result.total += item.count;
    }
    result
}

impl GraphPr {
    fn into_pull_request(self) -> PullRequest {
        let repo = self.repository.name_with_owner;
        let check_counts = check_counts(self.commits.nodes.last());
        let mut unresolved_thread_authors: Vec<String> = self
            .review_threads
            .nodes
            .iter()
            .filter(|thread| !thread.is_resolved)
            .flat_map(|thread| thread.comments.nodes.iter())
            .filter_map(|comment| comment.author.as_ref().map(|author| author.login.clone()))
            .collect();
        unresolved_thread_authors.sort();
        unresolved_thread_authors.dedup();
        let review_requested_at = self
            .review_requests
            .nodes
            .iter()
            .filter_map(|request| request.created_at.clone())
            .min();
        let approved_by = self
            .latest_opinionated_reviews
            .nodes
            .iter()
            .filter(|review| review.state == "APPROVED")
            .filter_map(|review| review.author.as_ref().map(|author| author.login.clone()))
            .collect();
        let changes_by = self
            .latest_opinionated_reviews
            .nodes
            .iter()
            .filter(|review| review.state == "CHANGES_REQUESTED")
            .filter_map(|review| review.author.as_ref().map(|author| author.login.clone()))
            .collect();
        let requested_reviewers = self
            .review_requests
            .nodes
            .iter()
            .filter_map(|node| {
                node.requested_reviewer.as_ref().and_then(|reviewer| {
                    reviewer
                        .login
                        .clone()
                        .or_else(|| reviewer.slug.as_ref().map(|slug| format!("@{slug}")))
                })
            })
            .collect();
        PullRequest {
            id: format!("{repo}#{}", self.number),
            repo,
            number: self.number,
            title: self.title,
            author: self.author.map(|author| author.login).unwrap_or_default(),
            head_ref: self.head_ref_name,
            base_ref: self.base_ref_name,
            state: self.state,
            is_draft: self.is_draft,
            mergeable: self.mergeable.unwrap_or_else(|| "UNKNOWN".into()),
            merge_state_status: self.merge_state_status.unwrap_or_default(),
            review_decision: self.review_decision.unwrap_or_default(),
            unresolved_threads: self
                .review_threads
                .nodes
                .iter()
                .filter(|thread| !thread.is_resolved)
                .count() as u32,
            unresolved_thread_authors,
            review_requested_at,
            additions: self.additions,
            deletions: self.deletions,
            changed_files: self.changed_files,
            comments_count: self.comments.total_count,
            comments: self
                .comments
                .nodes
                .into_iter()
                .map(|comment| comment.body)
                .collect(),
            labels: self
                .labels
                .nodes
                .into_iter()
                .map(|label| label.name)
                .collect(),
            checks: self
                .commits
                .nodes
                .last()
                .and_then(|node| node.commit.status_check_rollup.as_ref()?.state.clone())
                .unwrap_or_else(|| "UNKNOWN".into()),
            check_counts,
            approved_by,
            changes_by,
            requested_reviewers,
            url: self.url,
            created_at: self.created_at,
            updated_at: self.updated_at,
            body: self.body.unwrap_or_default(),
            section_ids: Vec::new(),
            merge_queue_position: self.merge_queue_entry.map(|entry| entry.position),
            potential_commit_oid: self.potential_merge_commit.map(|commit| commit.oid),
            head_repository_owner_login: self.head_repository_owner.map(|owner| owner.login),
            inline_comments: self
                .review_threads
                .nodes
                .into_iter()
                .flat_map(|thread| {
                    let thread_id = (!thread.id.is_empty()).then_some(thread.id);
                    thread
                        .comments
                        .nodes
                        .into_iter()
                        .map(move |comment| InlineReviewComment {
                            id: (!comment.id.is_empty()).then_some(comment.id),
                            database_id: comment.database_id,
                            thread_id: thread_id.clone(),
                            path: if comment.path.is_empty() {
                                thread.path.clone()
                            } else {
                                comment.path
                            },
                            line: comment.line.or(thread.line),
                            body: comment.body,
                            author: comment
                                .author
                                .map(|author| author.login)
                                .unwrap_or_default(),
                        })
                })
                .collect(),
        }
    }
}

const SEARCH_QUERY: &str = r#"query SearchPRs($q: String!) {
  search(query: $q, type: ISSUE, first: 100) {
    nodes { ... on PullRequest {
      number title url state isDraft createdAt updatedAt
      repository { nameWithOwner }
      author { login }
      commits(last: 1) { nodes { commit { statusCheckRollup { state contexts { checkRunCountsByState { state count } statusContextCountsByState { state count } } } } } }
    } }
  }
}"#;

const DETAILS_FIELDS: &str = r#"
      number title url body state isDraft mergeable mergeStateStatus reviewDecision
      headRefName baseRefName
      createdAt updatedAt additions deletions changedFiles
      repository { nameWithOwner }
      author { login }
      headRepositoryOwner { login }
      mergeQueueEntry { position }
      potentialMergeCommit { oid }
      reviewThreads(first: 100) { totalCount nodes { id isResolved path line comments(first: 20) { nodes { id databaseId path line body author { login } } } } }
      reviewRequests(first: 100) { nodes { requestedReviewer { ... on User { login } ... on Team { slug } } } }
      latestOpinionatedReviews(first: 100) { nodes { state author { login } } }
      comments(first: 100) { totalCount nodes { body } }
      commits(last: 1) { nodes { commit { statusCheckRollup { state contexts { checkRunCountsByState { state count } statusContextCountsByState { state count } } } } } }
"#;

pub fn qualified_query(query: &str) -> String {
    format!("{query} is:pr is:open archived:false")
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

async fn run_gh(args: &[String]) -> Result<String, String> {
    run_gh_input(args, None).await
}

async fn run_gh_input(args: &[String], stdin: Option<&str>) -> Result<String, String> {
    let gh = find_gh()?;
    let path = std::env::var("PATH").unwrap_or_default();
    let path = format!("/opt/homebrew/bin:/usr/local/bin:{path}");
    let mut command = tokio::process::Command::new(gh);
    command.args(args).env("PATH", path);
    let output = if let Some(input) = stdin {
        use tokio::io::AsyncWriteExt;
        command.stdin(std::process::Stdio::piped());
        let mut child = command
            .spawn()
            .map_err(|error| format!("failed to run gh: {error}"))?;
        let write_result = match child.stdin.take() {
            Some(mut writer) => writer.write_all(input.as_bytes()).await,
            None => Err(std::io::Error::new(
                std::io::ErrorKind::BrokenPipe,
                "gh stdin was not piped",
            )),
        };
        let output = child
            .wait_with_output()
            .await
            .map_err(|error| format!("failed to run gh: {error}"))?;
        if output.status.success() {
            write_result.map_err(|error| format!("failed to write gh stdin: {error}"))?;
        }
        output
    } else {
        command
            .output()
            .await
            .map_err(|error| format!("failed to run gh: {error}"))?
    };
    finish_gh_output(output)
}

fn finish_gh_output(output: std::process::Output) -> Result<String, String> {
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

fn decode_slurped<T: serde::de::DeserializeOwned>(raw: &str) -> Result<Vec<T>, String> {
    let value: serde_json::Value =
        serde_json::from_str(raw).map_err(|error| format!("invalid gh response: {error}"))?;
    let items = match value {
        serde_json::Value::Array(pages)
            if pages
                .iter()
                .all(|page| matches!(page, serde_json::Value::Array(_))) =>
        {
            pages
                .into_iter()
                .flat_map(|page| match page {
                    serde_json::Value::Array(items) => items,
                    _ => Vec::new(),
                })
                .collect()
        }
        serde_json::Value::Array(items) => items,
        serde_json::Value::Null => Vec::new(),
        _ => return Err("expected a JSON array from gh api".into()),
    };
    items
        .into_iter()
        .map(|item| {
            serde_json::from_value(item).map_err(|error| format!("invalid gh response: {error}"))
        })
        .collect()
}

#[tauri::command]
pub async fn approve_pr(pr: PullRequest, message: String) -> Result<(), String> {
    run_gh(&approval_args(&pr.repo, pr.number, &message))
        .await
        .map(|_| ())
}

fn approval_args(repo: &str, number: u32, message: &str) -> Vec<String> {
    let mut args = vec![
        "pr".into(),
        "review".into(),
        number.to_string(),
        "--repo".into(),
        repo.into(),
        "--approve".into(),
    ];
    if !message.trim().is_empty() {
        args.push("--body".into());
        args.push(message.into());
    }
    args
}

#[tauri::command]
pub async fn list_labels(repo: String) -> Result<Vec<String>, String> {
    #[derive(Deserialize)]
    struct Label {
        name: String,
    }
    let raw = run_gh(&[
        "label".into(),
        "list".into(),
        "--repo".into(),
        repo,
        "--limit".into(),
        "200".into(),
        "--json".into(),
        "name".into(),
    ])
    .await?;
    let mut labels: Vec<String> = serde_json::from_str::<Vec<Label>>(&raw)
        .map_err(|error| format!("invalid gh label response: {error}"))?
        .into_iter()
        .map(|label| label.name)
        .collect();
    labels.sort();
    Ok(labels)
}

fn add_label_args(repo: &str, number: u32, labels: Vec<String>) -> Result<Vec<String>, String> {
    let labels: std::collections::BTreeSet<String> = labels
        .into_iter()
        .filter(|label| !label.trim().is_empty())
        .collect();
    if labels.is_empty() {
        return Err("Select at least one label.".into());
    }
    let mut args = vec![
        "pr".into(),
        "edit".into(),
        number.to_string(),
        "--repo".into(),
        repo.into(),
    ];
    for label in labels {
        args.push("--add-label".into());
        args.push(label);
    }
    Ok(args)
}

#[tauri::command]
pub async fn add_labels(pr: PullRequest, labels: Vec<String>) -> Result<(), String> {
    run_gh(&add_label_args(&pr.repo, pr.number, labels)?)
        .await
        .map(|_| ())
}

#[derive(Debug, Deserialize)]
struct Collaborator {
    login: String,
}

#[derive(Debug, Deserialize)]
struct TeamSummary {
    slug: String,
}

fn collaborator_args(repo: &str, affiliation: &str) -> Vec<String> {
    vec![
        "api".into(),
        format!("repos/{repo}/collaborators?affiliation={affiliation}&per_page=100"),
        "--paginate".into(),
        "--slurp".into(),
    ]
}

fn paginated_api_args(endpoint: &str) -> Vec<String> {
    vec![
        "api".into(),
        format!(
            "{endpoint}{}",
            if endpoint.contains('?') { "&" } else { "?" }.to_owned() + "per_page=100"
        ),
        "--paginate".into(),
        "--slurp".into(),
    ]
}

fn merge_reviewer_candidates(
    direct: Vec<String>,
    team: Vec<String>,
    author: Option<&str>,
    requested: &[String],
) -> Vec<String> {
    let excluded: std::collections::HashSet<String> = author
        .into_iter()
        .map(str::trim)
        .filter(|login| !login.is_empty())
        .map(str::to_ascii_lowercase)
        .chain(
            requested
                .iter()
                .map(|login| login.trim().trim_start_matches('@').to_ascii_lowercase())
                .filter(|login| !login.is_empty()),
        )
        .collect();
    direct
        .into_iter()
        .chain(team)
        .map(|login| login.trim().trim_start_matches('@').to_owned())
        .filter(|login| !login.is_empty() && !excluded.contains(&login.to_ascii_lowercase()))
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .collect()
}

/// List reviewer candidates from direct collaborators, inherited collaborators,
/// and repository team members. Author and already requested reviewers are excluded.
#[tauri::command]
pub async fn list_reviewers(
    repo: String,
    author: Option<String>,
    requested: Option<Vec<String>>,
) -> Result<Vec<String>, String> {
    let direct_raw = run_gh(&collaborator_args(&repo, "direct")).await?;
    let direct: Vec<String> = decode_slurped::<Collaborator>(&direct_raw)?
        .into_iter()
        .map(|collaborator| collaborator.login)
        .collect();

    let mut team_logins = Vec::new();
    if let Ok(all_raw) = run_gh(&collaborator_args(&repo, "all")).await {
        if let Ok(all) = decode_slurped::<Collaborator>(&all_raw) {
            team_logins.extend(all.into_iter().map(|collaborator| collaborator.login));
        }
    }
    if let Ok(teams_raw) = run_gh(&paginated_api_args(&format!("repos/{repo}/teams"))).await {
        if let Ok(teams) = decode_slurped::<TeamSummary>(&teams_raw) {
            let owner = repo.split('/').next().unwrap_or("");
            for team in teams {
                let slug = team.slug.trim();
                if owner.is_empty() || slug.is_empty() {
                    continue;
                }
                if let Ok(members_raw) = run_gh(&paginated_api_args(&format!(
                    "orgs/{owner}/teams/{slug}/members"
                )))
                .await
                {
                    if let Ok(members) = decode_slurped::<Collaborator>(&members_raw) {
                        team_logins.extend(members.into_iter().map(|member| member.login));
                    }
                }
            }
        }
    }

    Ok(merge_reviewer_candidates(
        direct,
        team_logins,
        author.as_deref(),
        requested.as_deref().unwrap_or(&[]),
    ))
}

fn reviewer_args(repo: &str, number: u32, reviewers: Vec<String>) -> Result<Vec<String>, String> {
    let reviewers: std::collections::BTreeSet<String> = reviewers
        .into_iter()
        .map(|reviewer| reviewer.trim().to_owned())
        .filter(|reviewer| !reviewer.is_empty())
        .collect();
    if reviewers.is_empty() {
        return Err("Select at least one reviewer.".into());
    }
    let mut args = vec![
        "pr".into(),
        "edit".into(),
        number.to_string(),
        "--repo".into(),
        repo.into(),
    ];
    for reviewer in reviewers {
        args.push("--add-reviewer".into());
        args.push(reviewer);
    }
    Ok(args)
}

#[tauri::command]
pub async fn request_reviewers(pr: PullRequest, reviewers: Vec<String>) -> Result<(), String> {
    run_gh(&reviewer_args(&pr.repo, pr.number, reviewers)?)
        .await
        .map(|_| ())
}

fn assign_self_args(repo: &str, number: u32) -> Vec<String> {
    vec![
        "pr".into(),
        "edit".into(),
        number.to_string(),
        "--repo".into(),
        repo.into(),
        "--add-assignee".into(),
        "@me".into(),
    ]
}

#[tauri::command]
pub async fn assign_self(pr: PullRequest) -> Result<(), String> {
    run_gh(&assign_self_args(&pr.repo, pr.number))
        .await
        .map(|_| ())
}

#[derive(Serialize)]
pub struct GithubAccount {
    pub username: String,
    pub hostname: String,
    pub active: bool,
}

fn parse_auth_accounts(output: &str) -> Vec<GithubAccount> {
    let mut accounts = Vec::new();
    let mut hostname = String::from("github.com");
    for line in output.lines() {
        let trimmed = line.trim();
        if !line.starts_with(char::is_whitespace) && !trimmed.is_empty() {
            hostname = trimmed.to_string();
        } else if let Some(username) = trimmed.split(" account ").nth(1).and_then(|value| value.split_whitespace().next()) {
            accounts.push(GithubAccount { username: username.to_string(), hostname: hostname.clone(), active: false });
        } else if trimmed == "- Active account: true" {
            if let Some(account) = accounts.last_mut() { account.active = true; }
        }
    }
    accounts
}

#[tauri::command]
pub async fn github_accounts() -> Result<Vec<GithubAccount>, String> {
    run_gh(&["auth".into(), "status".into()]).await.map(|output| parse_auth_accounts(&output))
}

#[tauri::command]
pub async fn github_switch_account(username: String, hostname: String) -> Result<(), String> {
    run_gh(&["auth".into(), "switch".into(), "--hostname".into(), hostname, "--user".into(), username]).await.map(|_| ())
}

#[tauri::command]
pub async fn github_user() -> Result<String, String> {
    run_gh(&["api".into(), "user".into(), "--jq".into(), ".login".into()])
        .await
        .map(|value| value.trim().to_string())
}

fn graphql_error(errors: Vec<serde_json::Value>) -> String {
    errors
        .iter()
        .map(ToString::to_string)
        .collect::<Vec<_>>()
        .join("\n")
}

async fn search_basic(query: &str) -> Result<Vec<BasicPr>, String> {
    let args = vec![
        "api".into(),
        "graphql".into(),
        "-f".into(),
        format!("query={SEARCH_QUERY}"),
        "-f".into(),
        format!("q={}", qualified_query(query)),
    ];
    let raw = run_gh(&args).await?;
    let response: BasicSearchResponse = serde_json::from_str(&raw)
        .map_err(|error| format!("invalid gh search response: {error}"))?;
    if let Some(errors) = response.errors.filter(|errors| !errors.is_empty()) {
        return Err(graphql_error(errors));
    }
    Ok(response
        .data
        .map(|data| data.search.nodes.into_iter().flatten().collect())
        .unwrap_or_default())
}

fn search_checks(basic: &BasicPr) -> Option<(String, CheckCounts)> {
    let commit = basic.commits.nodes.last()?;
    let checks = commit
        .commit
        .status_check_rollup
        .as_ref()
        .and_then(|rollup| rollup.state.clone())
        .unwrap_or_default();
    Some((checks, check_counts(Some(commit))))
}

fn pr_key(pr: &BasicPr) -> String {
    format!("{}#{}", pr.repository.name_with_owner, pr.number)
}

fn cache_entry_fresh(
    cache: &HashMap<String, (String, serde_json::Value)>,
    key: &str,
    updated_at: &str,
    force_refresh: bool,
) -> bool {
    !force_refresh && cache
        .get(key)
        .is_some_and(|(cached_at, _)| cached_at == updated_at)
}

fn details_batch_query(prs: &[&BasicPr]) -> String {
    let selections = prs.iter().enumerate().map(|(index, pr)| {
        let query = format!("repo:{} {} is:pr", pr.repository.name_with_owner, pr.number);
        format!(
            "pr_{index}: search(query: {query:?}, type: ISSUE, first: 1) {{ nodes {{ ... on PullRequest {{ {DETAILS_FIELDS} }} }} }}"
        )
    }).collect::<Vec<_>>().join("\n");
    format!("query EnrichPullRequests {{ {selections} }}")
}

async fn fetch_detail_nodes(
    prs: &[&BasicPr],
) -> Result<HashMap<String, serde_json::Value>, String> {
    let args = vec![
        "api".into(),
        "graphql".into(),
        "-f".into(),
        format!("query={}", details_batch_query(prs)),
    ];
    let raw = run_gh(&args).await?;
    let response: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|error| format!("invalid gh details response: {error}"))?;
    if let Some(errors) = response
        .get("errors")
        .and_then(|value| value.as_array())
        .filter(|errors| !errors.is_empty())
    {
        return Err(graphql_error(errors.clone()));
    }
    let data = response
        .get("data")
        .and_then(|value| value.as_object())
        .ok_or_else(|| "missing data in gh details response".to_string())?;
    let mut nodes = HashMap::new();
    for (index, pr) in prs.iter().enumerate() {
        if let Some(node) = data
            .get(&format!("pr_{index}"))
            .and_then(|search| search.get("nodes"))
            .and_then(|nodes| nodes.get(0))
            .filter(|node| !node.is_null())
        {
            nodes.insert(pr_key(pr), node.clone());
        }
    }
    Ok(nodes)
}

pub async fn search_prs_with_cache(
    queries: Vec<(String, String, String)>,
    force_refresh: bool,
    cache: &DetailCache,
) -> Result<SearchResult, String> {
    let mut detail_cache = cache.0.lock().await;
    let mut found = HashMap::<String, PullRequest>::new();
    let mut sections = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for (id, label, query) in queries {
        let mut search = search_basic(&query).await;
        if search.is_err() {
            search = search_basic(&query).await;
        }
        let basic_prs = match search {
            Ok(prs) => prs,
            Err(error) => {
                eprintln!("[quak-gh] queue {label} search failed: {error}");
                sections.push(SectionResult {
                    id,
                    label,
                    count: 0,
                    failed: true,
                    error: Some(error),
                });
                continue;
            }
        };
        let count = basic_prs.len();
        let mut detail_errors = Vec::new();
        let missing = basic_prs
            .iter()
            .enumerate()
            .filter_map(|(index, pr)| {
                let key = pr_key(pr);
                seen.insert(key.clone());
                let fresh = cache_entry_fresh(&detail_cache, &key, &pr.updated_at, force_refresh);
                if fresh {
                    None
                } else {
                    Some(index)
                }
            })
            .collect::<Vec<_>>();
        for chunk in missing.chunks(5) {
            let refs = chunk
                .iter()
                .map(|index| &basic_prs[*index])
                .collect::<Vec<_>>();
            match fetch_detail_nodes(&refs).await {
                Ok(nodes) => {
                    for pr in refs {
                        let key = pr_key(pr);
                        if let Some(node) = nodes.get(&key) {
                            detail_cache.insert(key, (pr.updated_at.clone(), node.clone()));
                        }
                    }
                }
                Err(error) => {
                    eprintln!("[quak-gh] queue {label} detail batch failed: {error}");
                    detail_errors.push(error);
                }
            }
        }
        for basic in basic_prs {
            let key = pr_key(&basic);
            let search_checks = search_checks(&basic);
            let details = detail_cache
                .get(&key)
                .filter(|(updated_at, _)| updated_at == &basic.updated_at)
                .map(|(_, node)| serde_json::from_value::<GraphPr>(node.clone()));
            let mut pr = match details {
                Some(Ok(graph)) => graph.into_pull_request(),
                Some(Err(error)) => {
                    detail_errors.push(format!("{key}: invalid details: {error}"));
                    basic.into_graph_pr().into_pull_request()
                }
                None => basic.into_graph_pr().into_pull_request(),
            };
            if let Some((checks, check_counts)) = search_checks {
                pr.checks = checks;
                pr.check_counts = check_counts;
            }
            if let Some(existing) = found.get_mut(&pr.id) {
                if !existing.section_ids.contains(&id) {
                    existing.section_ids.push(id.clone());
                }
            } else {
                pr.section_ids.push(id.clone());
                found.insert(pr.id.clone(), pr);
            }
        }
        eprintln!(
            "[quak-gh] queue {label}: {count} PRs, {} cached, {} detail errors",
            count - missing.len(),
            detail_errors.len()
        );
        sections.push(SectionResult {
            id,
            label,
            count,
            failed: !detail_errors.is_empty(),
            error: if detail_errors.is_empty() {
                None
            } else {
                Some(detail_errors.join(" · "))
            },
        });
    }
    let mut prs: Vec<_> = found.into_values().collect();
    detail_cache.retain(|key, _| seen.contains(key));
    prs.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(SearchResult { prs, sections })
}

#[tauri::command]
pub async fn search_prs(
    queries: Vec<(String, String, String)>,
    force_refresh: bool,
    cache: tauri::State<'_, DetailCache>,
) -> Result<SearchResult, String> {
    search_prs_with_cache(queries, force_refresh, &cache).await
}

fn ready_args(repo: &str, number: u32) -> Vec<String> {
    ["pr", "ready"]
        .into_iter()
        .map(str::to_owned)
        .chain([number.to_string(), "--repo".into(), repo.to_owned()])
        .collect()
}

fn validate_ready(pr: &PullRequest, force: bool) -> Result<(), String> {
    if force {
        if pr.merge_state_status != "BLOCKED" {
            return Err(
                "Force-ready is only available when the pull request merge state is BLOCKED."
                    .into(),
            );
        }
        if pr.check_counts.failed > 0 || pr.checks == "FAILURE" {
            return Err("Force-ready is not allowed while checks are failing.".into());
        }
        return Ok(());
    }
    if !pr.is_draft {
        return Err(format!(
            "{}#{} is already ready for review.",
            pr.repo, pr.number
        ));
    }
    if pr.review_decision == "CHANGES_REQUESTED" {
        return Err(format!(
            "{}#{} has requested changes; resolve them before marking ready.",
            pr.repo, pr.number
        ));
    }
    Ok(())
}

/// Mark the selected draft pull request ready for review. No checkout or
/// working-tree state is involved; the explicit GitHub target is sufficient.
#[tauri::command]
pub async fn mark_pr_ready(pr: PullRequest, force: Option<bool>) -> Result<(), String> {
    validate_ready(&pr, force.unwrap_or(false))?;
    run_gh(&ready_args(&pr.repo, pr.number)).await?;
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MergePolicy {
    merge_commit_allowed: bool,
    squash_merge_allowed: bool,
    rebase_merge_allowed: bool,
}

fn preferred_merge_strategy(policy: &MergePolicy) -> Result<(&'static str, &'static str), String> {
    if policy.merge_commit_allowed {
        Ok(("--merge", "merge"))
    } else if policy.squash_merge_allowed {
        Ok(("--squash", "squash"))
    } else if policy.rebase_merge_allowed {
        Ok(("--rebase", "rebase"))
    } else {
        Err("Repository does not allow merge, squash, or rebase merges.".into())
    }
}

fn merge_args(repo: &str, number: u32, strategy: &str) -> Vec<String> {
    ["pr", "merge"]
        .into_iter()
        .map(str::to_owned)
        .chain([
            number.to_string(),
            "--repo".into(),
            repo.to_owned(),
            strategy.to_owned(),
        ])
        .collect()
}

fn explicit_merge_strategy(strategy: &str) -> Result<&'static str, String> {
    match strategy.trim().to_ascii_lowercase().as_str() {
        "merge" => Ok("--merge"),
        "squash" => Ok("--squash"),
        "rebase" => Ok("--rebase"),
        _ => Err(format!(
            "Unsupported merge strategy '{strategy}'. Use merge, squash, or rebase."
        )),
    }
}

/// Merge through GitHub using an explicit strategy or the repository's preferred
/// enabled strategy. Never passes `--admin` or `--auto`.
#[tauri::command]
pub async fn merge_pr(pr: PullRequest, strategy: Option<String>) -> Result<String, String> {
    if let Some(strategy) = strategy.filter(|value| !value.trim().is_empty()) {
        let flag = explicit_merge_strategy(&strategy)?;
        run_gh(&merge_args(&pr.repo, pr.number, flag)).await?;
        return Ok(flag.trim_start_matches("--").to_string());
    }
    let policy_args: Vec<String> = [
        "repo",
        "view",
        &pr.repo,
        "--json",
        "mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed",
    ]
    .into_iter()
    .map(str::to_owned)
    .collect();
    let raw = run_gh(&policy_args).await?;
    let policy: MergePolicy = serde_json::from_str(&raw).map_err(|error| error.to_string())?;
    let (flag, label) = preferred_merge_strategy(&policy)?;
    run_gh(&merge_args(&pr.repo, pr.number, flag)).await?;
    Ok(label.into())
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewCommentInput {
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub line: Option<u32>,
    #[serde(default)]
    pub start_line: Option<u32>,
    #[serde(default)]
    pub side: Option<String>,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub thread_id: Option<String>,
    #[serde(default)]
    pub in_reply_to: Option<u64>,
}

const THREAD_LAST_COMMENT_QUERY: &str = r#"query($id: ID!) {
  node(id: $id) {
    ... on PullRequestReviewThread {
      comments(last: 1) { nodes { databaseId } }
    }
  }
}"#;

const REVIEW_STATE_QUERY: &str = r#"query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      isDraft
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
    }
  }
}"#;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReviewStateResponse {
    data: Option<ReviewStateData>,
    errors: Option<Vec<serde_json::Value>>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReviewStateData {
    repository: Option<ReviewStateRepo>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReviewStateRepo {
    pull_request: Option<ReviewStatePr>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReviewStatePr {
    #[serde(default)]
    is_draft: bool,
    #[serde(default)]
    commits: Commits,
}
#[derive(Debug, Deserialize)]
struct ReviewSummary {
    id: u64,
    state: String,
}

fn validate_review(
    event: &str,
    body: &str,
    comments: &[ReviewCommentInput],
) -> Result<String, String> {
    let event = event.trim().to_ascii_uppercase().replace('-', "_");
    if !matches!(event.as_str(), "APPROVE" | "REQUEST_CHANGES" | "COMMENT") {
        return Err(format!(
            "Invalid review event '{event}'. Use APPROVE, REQUEST_CHANGES, or COMMENT."
        ));
    }
    let body = body.trim();
    if event == "REQUEST_CHANGES" && body.is_empty() {
        return Err("A review body is required when requesting changes.".into());
    }
    if event == "COMMENT" && body.is_empty() && comments.is_empty() {
        return Err("A comment review requires a body or at least one inline comment.".into());
    }
    for comment in comments {
        if comment.body.trim().is_empty() {
            return Err("Inline review comments require a body.".into());
        }
        let is_reply = comment.in_reply_to.is_some()
            || comment
                .thread_id
                .as_deref()
                .is_some_and(|id| !id.trim().is_empty());
        if !is_reply && (comment.path.trim().is_empty() || comment.line.unwrap_or(0) == 0) {
            return Err(
                "Inline review comments require a path and positive line, or a thread/reply target."
                    .into(),
            );
        }
        if let Some(side) = comment
            .side
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if !matches!(side.to_ascii_uppercase().as_str(), "LEFT" | "RIGHT") {
                return Err(format!("Invalid comment side '{side}'. Use LEFT or RIGHT."));
            }
        }
    }
    Ok(event)
}

fn build_review_comment(
    comment: &ReviewCommentInput,
    resolved_reply_to: Option<u64>,
) -> Result<serde_json::Value, String> {
    let body = comment.body.trim();
    if let Some(reply_to) = comment.in_reply_to.or(resolved_reply_to) {
        return Ok(serde_json::json!({ "in_reply_to": reply_to, "body": body }));
    }
    let path = comment.path.trim();
    let line = comment
        .line
        .filter(|line| *line > 0)
        .ok_or_else(|| "Inline review comments require a positive line.".to_string())?;
    let side = comment
        .side
        .as_deref()
        .map(str::trim)
        .filter(|side| !side.is_empty())
        .map(str::to_ascii_uppercase);
    let mut value = serde_json::json!({ "path": path, "line": line, "body": body });
    if let Some(side) = &side {
        value["side"] = serde_json::json!(side);
    }
    if let Some(start_line) = comment
        .start_line
        .filter(|start| *start > 0 && *start < line)
    {
        value["start_line"] = serde_json::json!(start_line);
        value["start_side"] = serde_json::json!(side.unwrap_or_else(|| "RIGHT".into()));
    }
    Ok(value)
}

fn review_payload(
    event: &str,
    body: &str,
    comments: &[serde_json::Value],
) -> Result<String, String> {
    let mut payload = serde_json::json!({ "event": event });
    if !body.trim().is_empty() {
        payload["body"] = serde_json::json!(body.trim());
    }
    if !comments.is_empty() {
        payload["comments"] = serde_json::Value::Array(comments.to_vec());
    }
    serde_json::to_string(&payload).map_err(|error| error.to_string())
}

fn thread_comment_id_args(thread_id: &str) -> Vec<String> {
    vec![
        "api".into(),
        "graphql".into(),
        "-f".into(),
        format!("query={THREAD_LAST_COMMENT_QUERY}"),
        "-f".into(),
        format!("id={thread_id}"),
    ]
}

fn decode_thread_comment_id(raw: &str) -> Result<u64, String> {
    let value: serde_json::Value = serde_json::from_str(raw)
        .map_err(|error| format!("invalid gh GraphQL response: {error}"))?;
    if let Some(errors) = value
        .get("errors")
        .and_then(|errors| errors.as_array())
        .filter(|errors| !errors.is_empty())
    {
        return Err(format!("failed to resolve review thread: {errors:?}"));
    }
    value
        .pointer("/data/node/comments/nodes/0/databaseId")
        .and_then(serde_json::Value::as_u64)
        .ok_or_else(|| "Review thread has no replyable comment.".into())
}

async fn resolve_thread_comment_id(thread_id: &str) -> Result<u64, String> {
    let raw = run_gh(&thread_comment_id_args(thread_id)).await?;
    decode_thread_comment_id(&raw)
}

fn review_state_args(repo: &str, number: u32) -> Result<Vec<String>, String> {
    let (owner, name) = repo
        .split_once('/')
        .filter(|(owner, name)| !owner.is_empty() && !name.is_empty() && !name.contains('/'))
        .ok_or_else(|| format!("Invalid repository '{repo}'. Expected owner/name."))?;
    Ok(vec![
        "api".into(),
        "graphql".into(),
        "-f".into(),
        format!("query={REVIEW_STATE_QUERY}"),
        "-f".into(),
        format!("owner={owner}"),
        "-f".into(),
        format!("name={name}"),
        "-F".into(),
        format!("number={number}"),
    ])
}

fn decode_review_state(raw: &str) -> Result<Option<(bool, String)>, String> {
    let response: ReviewStateResponse = serde_json::from_str(raw)
        .map_err(|error| format!("invalid gh GraphQL response: {error}"))?;
    if let Some(errors) = response.errors.filter(|errors| !errors.is_empty()) {
        return Err(format!(
            "failed to load pull request review state: {errors:?}"
        ));
    }
    Ok(response
        .data
        .and_then(|data| data.repository)
        .and_then(|repo| repo.pull_request)
        .map(|pr| {
            let state = pr
                .commits
                .nodes
                .last()
                .and_then(|node| node.commit.status_check_rollup.as_ref())
                .and_then(|rollup| rollup.state.clone())
                .unwrap_or_default();
            (pr.is_draft, state)
        }))
}

fn pending_review_args(repo: &str, number: u32) -> Vec<String> {
    paginated_api_args(&format!("repos/{repo}/pulls/{number}/reviews"))
}

fn submit_review_args(repo: &str, number: u32) -> Vec<String> {
    vec![
        "api".into(),
        "-X".into(),
        "POST".into(),
        format!("repos/{repo}/pulls/{number}/reviews"),
        "--input".into(),
        "-".into(),
    ]
}

fn pending_review_event_args(repo: &str, number: u32, review_id: u64) -> Vec<String> {
    vec![
        "api".into(),
        "-X".into(),
        "POST".into(),
        format!("repos/{repo}/pulls/{number}/reviews/{review_id}/events"),
        "--input".into(),
        "-".into(),
    ]
}

async fn find_pending_review(repo: &str, number: u32) -> Result<Option<u64>, String> {
    let raw = run_gh(&pending_review_args(repo, number)).await?;
    Ok(decode_slurped::<ReviewSummary>(&raw)?
        .into_iter()
        .filter(|review| review.state == "PENDING")
        .map(|review| review.id)
        .next_back())
}

#[tauri::command]
pub async fn submit_review(
    repo: String,
    number: u32,
    event: String,
    body: Option<String>,
    comments: Option<Vec<ReviewCommentInput>>,
    force: Option<bool>,
) -> Result<(), String> {
    let body = body.unwrap_or_default();
    let comments = comments.unwrap_or_default();
    let event = validate_review(&event, &body, &comments)?;

    if event == "APPROVE" && !force.unwrap_or(false) {
        let state_raw = run_gh(&review_state_args(&repo, number)?).await?;
        if let Some((is_draft, check_state)) = decode_review_state(&state_raw)? {
            if is_draft {
                return Err(format!(
                    "{repo}#{number} is a draft pull request and cannot be approved."
                ));
            }
            match check_state.as_str() {
                "PENDING" | "EXPECTED" => {
                    return Err(format!(
                        "Checks are still pending on {repo}#{number}; pass force: true to approve anyway."
                    ));
                }
                "FAILURE" | "ERROR" => {
                    return Err(format!(
                        "Checks are failing on {repo}#{number}; pass force: true to approve anyway."
                    ));
                }
                _ => {}
            }
        }
    }

    let mut payload_comments = Vec::with_capacity(comments.len());
    for comment in &comments {
        let resolved = match comment.in_reply_to {
            Some(id) => Some(id),
            None => match comment
                .thread_id
                .as_deref()
                .map(str::trim)
                .filter(|id| !id.is_empty())
            {
                Some(thread_id) => Some(resolve_thread_comment_id(thread_id).await?),
                None => None,
            },
        };
        payload_comments.push(build_review_comment(comment, resolved)?);
    }

    if let Some(review_id) = find_pending_review(&repo, number).await? {
        if !payload_comments.is_empty() {
            return Err(format!(
                "A pending review already exists on {repo}#{number}; submit or discard it before adding inline comments."
            ));
        }
        let payload = review_payload(&event, &body, &[])?;
        run_gh_input(
            &pending_review_event_args(&repo, number, review_id),
            Some(&payload),
        )
        .await?;
        return Ok(());
    }

    let payload = review_payload(&event, &body, &payload_comments)?;
    if let Err(error) = run_gh_input(&submit_review_args(&repo, number), Some(&payload)).await {
        if payload_comments.is_empty() && error.to_ascii_lowercase().contains("pending") {
            if let Some(review_id) = find_pending_review(&repo, number).await? {
                let payload = review_payload(&event, &body, &[])?;
                run_gh_input(
                    &pending_review_event_args(&repo, number, review_id),
                    Some(&payload),
                )
                .await?;
                return Ok(());
            }
        }
        return Err(error);
    }
    Ok(())
}

fn review_reply_args(
    repo: &str,
    number: u32,
    comment_id: u64,
    body: &str,
) -> Result<Vec<String>, String> {
    let body = body.trim();
    if body.is_empty() {
        return Err("A reply body is required.".into());
    }
    if comment_id == 0 {
        return Err("A positive commentId is required.".into());
    }
    Ok(vec![
        "api".into(),
        "-X".into(),
        "POST".into(),
        format!("repos/{repo}/pulls/{number}/comments/{comment_id}/replies"),
        "-f".into(),
        format!("body={body}"),
    ])
}

#[tauri::command]
pub async fn review_reply(
    repo: String,
    number: u32,
    comment_id: Option<u64>,
    thread_id: Option<String>,
    body: String,
) -> Result<(), String> {
    let comment_id = match comment_id.filter(|id| *id > 0) {
        Some(id) => id,
        None => {
            let thread_id = thread_id
                .as_deref()
                .map(str::trim)
                .filter(|id| !id.is_empty())
                .ok_or_else(|| "review_reply requires a commentId or threadId.".to_string())?;
            resolve_thread_comment_id(thread_id).await?
        }
    };
    run_gh(&review_reply_args(&repo, number, comment_id, &body)?).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_multiple_github_accounts_and_active_state() {
        let accounts = parse_auth_accounts("github.com\n  ✓ Logged in to github.com account work-user (keyring)\n  - Active account: true\n\n  ✓ Logged in to github.com account personal-user (keyring)\n  - Active account: false\n");
        assert_eq!(accounts.len(), 2);
        assert_eq!(accounts[0].username, "work-user");
        assert!(accounts[0].active);
        assert_eq!(accounts[1].username, "personal-user");
        assert!(!accounts[1].active);
    }

    #[test]
    fn adds_open_pull_request_qualifiers() {
        assert_eq!(
            qualified_query("author:@me"),
            "author:@me is:pr is:open archived:false"
        );
    }

    #[test]
    fn approval_targets_the_selected_pull_request_without_a_shell() {
        assert_eq!(
            approval_args("quak/db", 42, ":thumbsup: LGTM"),
            vec![
                "pr",
                "review",
                "42",
                "--repo",
                "quak/db",
                "--approve",
                "--body",
                ":thumbsup: LGTM"
            ]
        );
        assert_eq!(
            approval_args("quak/db", 42, "   "),
            vec!["pr", "review", "42", "--repo", "quak/db", "--approve"]
        );
    }

    #[test]
    fn label_edits_are_sorted_deduplicated_and_never_use_a_shell() {
        assert_eq!(
            add_label_args(
                "quak/db",
                42,
                vec!["needs review".into(), "bug".into(), "bug".into()]
            )
            .unwrap(),
            vec![
                "pr",
                "edit",
                "42",
                "--repo",
                "quak/db",
                "--add-label",
                "bug",
                "--add-label",
                "needs review"
            ]
        );
        assert!(add_label_args("quak/db", 42, vec![]).is_err());
    }

    #[test]
    fn reviewer_edits_are_sorted_deduplicated_and_explicitly_targeted() {
        assert_eq!(
            reviewer_args(
                "quak/db",
                42,
                vec!["zoe".into(), "ada".into(), "ada".into()]
            )
            .unwrap(),
            vec![
                "pr",
                "edit",
                "42",
                "--repo",
                "quak/db",
                "--add-reviewer",
                "ada",
                "--add-reviewer",
                "zoe"
            ]
        );
        assert!(reviewer_args("quak/db", 42, vec![" ".into()]).is_err());
        assert_eq!(
            assign_self_args("quak/db", 42),
            vec![
                "pr",
                "edit",
                "42",
                "--repo",
                "quak/db",
                "--add-assignee",
                "@me"
            ]
        );
    }

    #[test]
    fn merge_uses_repository_policy_priority_and_no_admin_or_auto_flags() {
        let policy = MergePolicy {
            merge_commit_allowed: false,
            squash_merge_allowed: true,
            rebase_merge_allowed: true,
        };
        let (flag, label) = preferred_merge_strategy(&policy).unwrap();
        assert_eq!(flag, "--squash");
        assert_eq!(label, "squash");
        assert_eq!(
            merge_args("quak/db", 42, flag),
            vec!["pr", "merge", "42", "--repo", "quak/db", "--squash"]
        );
        let disabled = MergePolicy {
            merge_commit_allowed: false,
            squash_merge_allowed: false,
            rebase_merge_allowed: false,
        };
        assert!(preferred_merge_strategy(&disabled).is_err());
    }

    #[test]
    fn ready_targets_the_selected_pull_request_without_checkout() {
        assert_eq!(
            ready_args("quak/db", 42),
            vec!["pr", "ready", "42", "--repo", "quak/db"]
        );
    }

    fn decode_graph_pr(raw: &str) -> GraphPr {
        let value: serde_json::Value = serde_json::from_str(raw).unwrap();
        serde_json::from_value(value["data"]["search"]["nodes"][0].clone()).unwrap()
    }

    #[test]
    fn decodes_graphql_pull_requests() {
        let raw = r#"{"data":{"search":{"nodes":[{"number":7,"title":"Ship it","url":"https://example/pr/7","body":"Body","state":"OPEN","isDraft":false,"mergeable":"MERGEABLE","mergeStateStatus":"CLEAN","reviewDecision":"APPROVED","createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-02T00:00:00Z","repository":{"nameWithOwner":"quak/db"},"author":{"login":"ada"},"reviewThreads":{"totalCount":2,"nodes":[{"isResolved":true},{"isResolved":false}]},"comments":{"totalCount":3,"nodes":[{"body":"Needs review"}]},"labels":{"nodes":[{"name":"bug"}]},"commits":{"nodes":[{"commit":{"statusCheckRollup":{"state":"SUCCESS"}}}]}}]}}}"#;
        let pr = decode_graph_pr(raw).into_pull_request();
        assert_eq!(pr.id, "quak/db#7");
        assert_eq!(pr.unresolved_threads, 1);
        assert_eq!(pr.comments_count, 3);
        assert_eq!(pr.comments, vec!["Needs review"]);
        assert_eq!(pr.labels, vec!["bug"]);
        assert_eq!(pr.checks, "SUCCESS");
        assert_eq!(pr.merge_queue_position, None);
        assert_eq!(pr.potential_commit_oid, None);
        assert_eq!(pr.head_repository_owner_login, None);
        assert!(pr.inline_comments.is_empty());
    }

    fn sample_pr() -> PullRequest {
        PullRequest {
            id: "quak/db#42".into(),
            repo: "quak/db".into(),
            number: 42,
            title: "Ship it".into(),
            author: "ada".into(),
            head_ref: "feature".into(),
            base_ref: "main".into(),
            state: "OPEN".into(),
            is_draft: true,
            mergeable: "MERGEABLE".into(),
            merge_state_status: "CLEAN".into(),
            review_decision: "REVIEW_REQUIRED".into(),
            url: "https://github.com/quak/db/pull/42".into(),
            checks: "SUCCESS".into(),
            check_counts: CheckCounts::default(),
            comments_count: 0,
            comments: Vec::new(),
            labels: Vec::new(),
            approved_by: Vec::new(),
            changes_by: Vec::new(),
            requested_reviewers: Vec::new(),
            unresolved_threads: 0,
            unresolved_thread_authors: Vec::new(),
            review_requested_at: None,
            additions: 1,
            deletions: 0,
            changed_files: 1,
            created_at: "2026-01-01T00:00:00Z".into(),
            updated_at: "2026-01-02T00:00:00Z".into(),
            body: String::new(),
            section_ids: Vec::new(),
            merge_queue_position: None,
            potential_commit_oid: None,
            head_repository_owner_login: None,
            inline_comments: Vec::new(),
        }
    }

    #[test]
    fn decodes_graphql_parity_fields_and_inline_comments() {
        let raw = r#"{
          "data": {
            "search": {
              "nodes": [{
                "number": 42,
                "title": "Queue it",
                "url": "https://github.com/quak/db/pull/42",
                "body": null,
                "state": "OPEN",
                "isDraft": false,
                "mergeable": "MERGEABLE",
                "mergeStateStatus": "BLOCKED",
                "reviewDecision": "APPROVED",
                "createdAt": "2026-01-01T00:00:00Z",
                "updatedAt": "2026-01-02T00:00:00Z",
                "repository": { "nameWithOwner": "quak/db" },
                "author": { "login": "ada" },
                "headRepositoryOwner": { "login": "fork-owner" },
                "mergeQueueEntry": { "position": 3 },
                "potentialMergeCommit": { "oid": "abc123def" },
                "reviewThreads": {
                  "totalCount": 1,
                  "nodes": [{
                    "id": "PRRT_1",
                    "isResolved": false,
                    "path": "src/lib.rs",
                    "line": 12,
                    "comments": {
                      "nodes": [{
                        "id": "PRRC_1",
                        "databaseId": 9001,
                        "path": "src/lib.rs",
                        "line": 14,
                        "body": "Fix this line",
                        "author": { "login": "bob" }
                      }]
                    }
                  }]
                },
                "reviewRequests": { "nodes": [] },
                "latestOpinionatedReviews": { "nodes": [] },
                "comments": { "totalCount": 1, "nodes": [{ "body": "LGTM" }] },
                "labels": { "nodes": [] },
                "commits": { "nodes": [{ "commit": { "statusCheckRollup": { "state": "SUCCESS", "contexts": { "checkRunCountsByState": [{ "state": "SUCCESS", "count": 1 }, { "state": "FAILURE", "count": 1 }, { "state": "PENDING", "count": 1 }, { "state": "CANCELLED", "count": 1 }], "statusContextCountsByState": [{ "state": "SUCCESS", "count": 1 }] } } } }] }
              }]
            }
          }
        }"#;
        let pr = decode_graph_pr(raw).into_pull_request();
        assert_eq!(pr.merge_queue_position, Some(3));
        assert_eq!(pr.potential_commit_oid.as_deref(), Some("abc123def"));
        assert_eq!(
            pr.head_repository_owner_login.as_deref(),
            Some("fork-owner")
        );
        assert_eq!(pr.comments, vec!["LGTM"]);
        assert_eq!(pr.unresolved_threads, 1);
        assert_eq!(pr.check_counts.total, 4);
        assert_eq!(pr.check_counts.passed, 2);
        assert_eq!(pr.check_counts.failed, 1);
        assert_eq!(pr.check_counts.running, 1);
        assert_eq!(pr.check_counts.cancelled, 1);
        assert_eq!(pr.comments, vec!["LGTM"]);
        assert_eq!(pr.inline_comments[0].database_id, Some(9001));
        assert_eq!(pr.inline_comments[0].thread_id.as_deref(), Some("PRRT_1"));
        let comment = &pr.inline_comments[0];
        assert_eq!(comment.id.as_deref(), Some("PRRC_1"));
        assert_eq!(comment.database_id, Some(9001));
        assert_eq!(comment.thread_id.as_deref(), Some("PRRT_1"));
        assert_eq!(comment.path, "src/lib.rs");
        assert_eq!(comment.line, Some(14));
        assert_eq!(comment.body, "Fix this line");
        assert_eq!(comment.author, "bob");

        let json = serde_json::to_value(&pr).unwrap();
        assert_eq!(json["mergeQueuePosition"], 3);
        assert_eq!(json["potentialCommitOid"], "abc123def");
        assert_eq!(json["headRepositoryOwnerLogin"], "fork-owner");
        assert_eq!(json["inlineComments"][0]["threadId"], "PRRT_1");

        let old_json = serde_json::to_value(sample_pr()).unwrap();
        let decoded: PullRequest = serde_json::from_value(old_json).unwrap();
        assert_eq!(decoded.merge_queue_position, None);
        assert!(decoded.inline_comments.is_empty());
    }

    #[test]
    fn detail_batches_use_aliases_and_cache_by_updated_at() {
        let basic = |number| BasicPr {
            number,
            title: "Title".into(),
            url: "https://example.test/pr".into(),
            state: "OPEN".into(),
            is_draft: false,
            created_at: "2026-01-01".into(),
            updated_at: "2026-01-02".into(),
            repository: Repository {
                name_with_owner: "acme/widgets".into(),
            },
            author: Some(Author {
                login: "ada".into(),
            }),
            commits: Commits::default(),
        };
        let one = basic(1);
        let two = basic(2);
        let query = details_batch_query(&[&one, &two]);
        assert!(query.contains("pr_0: search"));
        assert!(query.contains("pr_1: search"));
        assert!(query.contains("2 is:pr"));
        assert!(!query.contains("$q"));

        let mut cache = HashMap::new();
        cache.insert(
            "acme/widgets#1".into(),
            ("2026-01-02".into(), serde_json::Value::Null),
        );
        assert!(cache_entry_fresh(&cache, "acme/widgets#1", "2026-01-02", false));
        assert!(!cache_entry_fresh(&cache, "acme/widgets#1", "2026-01-02", true));
        assert!(!cache_entry_fresh(&cache, "acme/widgets#1", "2026-01-03", false));
    }

    #[test]
    fn search_metadata_refreshes_checks_without_pr_updated_at_change() {
        let basic: BasicPr = serde_json::from_value(serde_json::json!({
            "number": 11481,
            "title": "Payment methods",
            "url": "https://example.test/pr/11481",
            "state": "OPEN",
            "createdAt": "2026-01-01",
            "updatedAt": "2026-01-02",
            "repository": { "nameWithOwner": "nomoapp/nomo-server-app" },
            "commits": { "nodes": [{ "commit": { "statusCheckRollup": {
                "state": "FAILURE",
                "contexts": {
                    "checkRunCountsByState": [
                        { "state": "SUCCESS", "count": 37 },
                        { "state": "FAILURE", "count": 1 },
                        { "state": "SKIPPED", "count": 26 }
                    ],
                    "statusContextCountsByState": []
                }
            } } }] }
        })).unwrap();
        let (checks, counts) = search_checks(&basic).unwrap();
        assert_eq!(checks, "FAILURE");
        assert_eq!(counts.failed, 1);
        assert_eq!(counts.passed, 37);
        assert_eq!(counts.total, 38);
        assert!(SEARCH_QUERY.contains("checkRunCountsByState"));
    }

    #[test]
    fn search_query_requests_parity_fields() {
        for field in [
            "mergeQueueEntry { position }",
            "potentialMergeCommit { oid }",
            "headRepositoryOwner { login }",
            "comments(first: 100) { totalCount nodes { body } }",
            "id databaseId path line body author { login }",
            "latestOpinionatedReviews(first: 100)",
        ] {
            assert!(
                DETAILS_FIELDS.contains(field),
                "missing {field} in DETAILS_QUERY"
            );
        }
    }

    #[test]
    fn decodes_slurped_and_flat_api_pages() {
        let paged = r#"[[{"login":"ada"}],[{"login":"bob"}]]"#;
        let logins: Vec<Collaborator> = decode_slurped(paged).unwrap();
        assert_eq!(
            logins.into_iter().map(|c| c.login).collect::<Vec<_>>(),
            vec!["ada", "bob"]
        );
        let flat = r#"[{"login":"zoe"}]"#;
        let logins: Vec<Collaborator> = decode_slurped(flat).unwrap();
        assert_eq!(logins[0].login, "zoe");
        let empty: Vec<Collaborator> = decode_slurped("[]").unwrap();
        assert!(empty.is_empty());
    }

    #[test]
    fn reviewer_candidates_merge_sources_and_exclude_author_and_requested() {
        assert_eq!(
            collaborator_args("quak/db", "direct"),
            vec![
                "api",
                "repos/quak/db/collaborators?affiliation=direct&per_page=100",
                "--paginate",
                "--slurp"
            ]
        );
        assert_eq!(
            paginated_api_args("orgs/quak/teams/core/members"),
            vec![
                "api",
                "orgs/quak/teams/core/members?per_page=100",
                "--paginate",
                "--slurp"
            ]
        );
        let reviewers = merge_reviewer_candidates(
            vec!["Ada".into(), "zoe".into(), " ".into()],
            vec!["bob".into(), "ada".into(), "@carol".into()],
            Some("ada"),
            &["@Carol".into()],
        );
        assert_eq!(reviewers, vec!["bob", "zoe"]);
    }

    #[test]
    fn ready_checks_draft_and_change_request_state_with_force_override() {
        let mut pr = sample_pr();
        assert!(validate_ready(&pr, false).is_ok());

        pr.review_decision = "CHANGES_REQUESTED".into();
        assert!(validate_ready(&pr, false).is_err());
        pr.review_decision = "REVIEW_REQUIRED".into();
        pr.is_draft = false;
        assert!(validate_ready(&pr, false).is_err());

        pr.merge_state_status = "BLOCKED".into();
        assert!(validate_ready(&pr, true).is_ok());
        pr.check_counts.failed = 1;
        assert!(validate_ready(&pr, true).is_err());
        pr.check_counts.failed = 0;
        pr.merge_state_status = "CLEAN".into();
        assert!(validate_ready(&pr, true).is_err());
    }

    #[test]
    fn explicit_merge_strategies_use_only_standard_flags() {
        for (strategy, flag) in [
            ("merge", "--merge"),
            ("squash", "--squash"),
            ("rebase", "--rebase"),
        ] {
            let parsed = explicit_merge_strategy(strategy).unwrap();
            assert_eq!(parsed, flag);
            let args = merge_args("quak/db", 42, parsed);
            assert_eq!(args, vec!["pr", "merge", "42", "--repo", "quak/db", flag]);
            assert!(!args.iter().any(|arg| arg == "--admin" || arg == "--auto"));
        }
        assert!(explicit_merge_strategy("admin").is_err());
    }

    #[test]
    fn review_validation_payloads_and_exact_args() {
        assert_eq!(validate_review("approve", "", &[]).unwrap(), "APPROVE");
        assert!(validate_review("REQUEST_CHANGES", "  ", &[]).is_err());
        assert!(validate_review("COMMENT", "", &[]).is_err());
        assert!(validate_review("INVALID", "", &[]).is_err());

        let inline = ReviewCommentInput {
            path: "src/main.rs".into(),
            line: Some(20),
            start_line: Some(18),
            side: Some("right".into()),
            body: "Needs a test".into(),
            thread_id: None,
            in_reply_to: None,
        };
        assert!(validate_review("COMMENT", "", std::slice::from_ref(&inline)).is_ok());
        let comment = build_review_comment(&inline, None).unwrap();
        assert_eq!(comment["path"], "src/main.rs");
        assert_eq!(comment["line"], 20);
        assert_eq!(comment["side"], "RIGHT");
        assert_eq!(comment["start_line"], 18);
        assert_eq!(comment["start_side"], "RIGHT");

        let reply = ReviewCommentInput {
            thread_id: Some("PRRT_1".into()),
            ..inline
        };
        let reply_json = build_review_comment(&reply, Some(9001)).unwrap();
        assert_eq!(
            reply_json,
            serde_json::json!({ "in_reply_to": 9001, "body": "Needs a test" })
        );

        let payload = review_payload("COMMENT", "Please fix", &[comment]).unwrap();
        let value: serde_json::Value = serde_json::from_str(&payload).unwrap();
        assert_eq!(value["event"], "COMMENT");
        assert_eq!(value["body"], "Please fix");
        assert_eq!(value["comments"].as_array().unwrap().len(), 1);

        assert_eq!(
            submit_review_args("quak/db", 42),
            vec![
                "api",
                "-X",
                "POST",
                "repos/quak/db/pulls/42/reviews",
                "--input",
                "-"
            ]
        );
        assert_eq!(
            pending_review_event_args("quak/db", 42, 77),
            vec![
                "api",
                "-X",
                "POST",
                "repos/quak/db/pulls/42/reviews/77/events",
                "--input",
                "-"
            ]
        );
        assert_eq!(
            thread_comment_id_args("PRRT_1"),
            vec![
                "api".to_string(),
                "graphql".into(),
                "-f".into(),
                format!("query={THREAD_LAST_COMMENT_QUERY}"),
                "-f".into(),
                "id=PRRT_1".into()
            ]
        );
        assert_eq!(
            decode_thread_comment_id(
                r#"{"data":{"node":{"comments":{"nodes":[{"databaseId":9001}]}}}}"#
            )
            .unwrap(),
            9001
        );
        assert!(
            decode_thread_comment_id(r#"{"data":null,"errors":[{"message":"nope"}]}"#).is_err()
        );

        assert_eq!(
            review_state_args("quak/db", 42).unwrap(),
            vec![
                "api".to_string(),
                "graphql".into(),
                "-f".into(),
                format!("query={REVIEW_STATE_QUERY}"),
                "-f".into(),
                "owner=quak".into(),
                "-f".into(),
                "name=db".into(),
                "-F".into(),
                "number=42".into()
            ]
        );
        assert!(review_state_args("invalid", 42).is_err());
        let state = decode_review_state(
            r#"{"data":{"repository":{"pullRequest":{"isDraft":true,"commits":{"nodes":[{"commit":{"statusCheckRollup":{"state":"PENDING"}}}]}}}}}"#,
        )
        .unwrap();
        assert_eq!(state, Some((true, "PENDING".into())));
    }

    #[test]
    fn search_core_uses_and_refreshes_the_detail_cache_without_real_gh() {
        // GH_PATH is process-wide; hold a mutex so env-dependent tests never race,
        // and restore the prior value (even on panic) via the guard drop.
        static ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
        struct GhPathGuard(Option<std::ffi::OsString>);
        impl Drop for GhPathGuard {
            fn drop(&mut self) {
                match self.0.take() {
                    Some(prev) => std::env::set_var("GH_PATH", prev),
                    None => std::env::remove_var("GH_PATH"),
                }
            }
        }
        let _env_guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let _gh_path_guard = GhPathGuard(std::env::var_os("GH_PATH"));
        let root = std::env::temp_dir().join(format!("quak-gh-fake-gh-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        let log = root.join("calls.log");
        let search_json = r#"{"data":{"search":{"nodes":[{"number":7,"title":"Basic title","url":"https://example.test/pr/7","state":"OPEN","createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-02T00:00:00Z","repository":{"nameWithOwner":"acme/widgets"},"author":{"login":"ada"},"commits":{"nodes":[]}}]}},"errors":null}"#;
        let details_json = r#"{"data":{"pr_0":{"nodes":[{"number":7,"title":"Detailed title","url":"https://example.test/pr/7","state":"OPEN","createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-02T00:00:00Z","repository":{"nameWithOwner":"acme/widgets"},"author":{"login":"ada"},"body":"Detailed body"}]}},"errors":null}"#;
        let script = format!(
            "#!/bin/bash\nprintf '%s\\n' \"$*\" >> '{}'\nfor arg in \"$@\"; do\n  case \"$arg\" in\n    *EnrichPullRequests*) printf '%s' '{}'; exit 0;;\n  esac\ndone\nfor arg in \"$@\"; do\n  case \"$arg\" in\n    *SearchPRs*) printf '%s' '{}'; exit 0;;\n  esac\ndone\nprintf '%s' '{{}}'\n",
            log.display(),
            details_json,
            search_json
        );
        let gh_path = root.join("gh");
        std::fs::write(&gh_path, &script).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&gh_path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        std::env::set_var("GH_PATH", &gh_path);

        let queries = || {
            vec![(
                "mine".to_string(),
                "Mine".to_string(),
                "author:@me".to_string(),
            )]
        };
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        let cache = DetailCache::default();
        let first = rt
            .block_on(search_prs_with_cache(queries(), true, &cache))
            .unwrap();
        assert_eq!(first.prs.len(), 1);
        assert_eq!(first.prs[0].id, "acme/widgets#7");
        assert_eq!(first.prs[0].title, "Detailed title");
        assert_eq!(first.prs[0].body, "Detailed body");
        assert_eq!(first.sections.len(), 1);
        assert!(!first.sections[0].failed);

        let log_text = std::fs::read_to_string(&log).unwrap();
        assert_eq!(log_text.matches("SearchPRs").count(), 1);
        assert_eq!(log_text.matches("EnrichPullRequests").count(), 1);

        let second = rt
            .block_on(search_prs_with_cache(queries(), false, &cache))
            .unwrap();
        let log_text = std::fs::read_to_string(&log).unwrap();
        assert_eq!(log_text.matches("SearchPRs").count(), 2);
        assert_eq!(
            log_text.matches("EnrichPullRequests").count(),
            1,
            "cached details must not refetch"
        );
        assert_eq!(second.prs[0].title, "Detailed title");

        rt.block_on(search_prs_with_cache(queries(), true, &cache))
            .unwrap();
        let log_text = std::fs::read_to_string(&log).unwrap();
        assert_eq!(
            log_text.matches("EnrichPullRequests").count(),
            2,
            "force refresh must refetch details"
        );

        let json = serde_json::to_value(&first).unwrap();
        assert_eq!(json["prs"][0]["id"], "acme/widgets#7");
        assert_eq!(json["prs"][0]["sectionIds"][0], "mine");
        assert_eq!(json["sections"][0]["failed"], false);

        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn review_reply_uses_exact_rest_args() {
        assert_eq!(
            review_reply_args("quak/db", 42, 9001, "Looks good").unwrap(),
            vec![
                "api",
                "-X",
                "POST",
                "repos/quak/db/pulls/42/comments/9001/replies",
                "-f",
                "body=Looks good"
            ]
        );
        assert!(review_reply_args("quak/db", 42, 9001, "  ").is_err());
        assert!(review_reply_args("quak/db", 42, 0, "hi").is_err());
    }
}
