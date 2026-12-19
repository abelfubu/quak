mod agent;
mod config;
mod github;

#[tauri::command]
async fn load_github_review(repo: String, number: u64) -> Result<github::GithubReview, String> {
    tauri::async_runtime::spawn_blocking(move || github::load_github_review(&repo, number))
        .await
        .map_err(|error| format!("GitHub review task failed: {error}"))?
}

#[tauri::command]
async fn load_github_patch_page(
    repo: String,
    number: u64,
    cursor: Option<String>,
) -> Result<github::GithubFilePage, String> {
    tauri::async_runtime::spawn_blocking(move || {
        github::load_github_patch_page(&repo, number, cursor.as_deref())
    })
    .await
    .map_err(|error| format!("GitHub patch-page task failed: {error}"))?
}

#[tauri::command]
async fn submit_github_review(
    repo: String,
    number: u64,
    submission: github::GithubReviewSubmission,
) -> Result<github::GithubSubmissionResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        github::submit_github_review(&repo, number, submission)
    })
    .await
    .map_err(|error| format!("GitHub review submission task failed: {error}"))?
}

#[tauri::command]
async fn reply_github_thread(repo: String, number: u64, thread_id: String, body: String) -> Result<github::GithubThread, String> {
    tauri::async_runtime::spawn_blocking(move || github::reply_github_thread(&repo, number, &thread_id, &body))
        .await
        .map_err(|error| format!("GitHub reply task failed: {error}"))?
}

#[tauri::command]
async fn update_github_comment(repo: String, comment_id: u64, body: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        github::update_github_comment(&repo, comment_id, &body)
    })
    .await
    .map_err(|error| format!("GitHub comment update task failed: {error}"))?
}

#[tauri::command]
async fn delete_github_comment(repo: String, comment_id: u64) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || github::delete_github_comment(&repo, comment_id))
        .await
        .map_err(|error| format!("GitHub comment deletion task failed: {error}"))?
}

#[tauri::command]
async fn load_agent_review(review_id: String) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || agent::load_agent_review(&review_id))
        .await
        .map_err(|error| format!("Agent review task failed: {error}"))?
}

#[tauri::command]
async fn submit_agent_review(
    review_id: String,
    submission: github::GithubReviewSubmission,
) -> Result<agent::AgentFeedbackResult, String> {
    tauri::async_runtime::spawn_blocking(move || agent::submit_agent_review(&review_id, &submission))
        .await
        .map_err(|error| format!("Agent feedback task failed: {error}"))?
}

pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.setup(|app| {
        use tauri::menu::{Menu, MenuItemKind};

        let menu = Menu::default(app.handle())?;
        for item in menu.items()? {
            let MenuItemKind::Submenu(submenu) = item else { continue };
            for child in submenu.items()? {
                let MenuItemKind::Predefined(predefined) = &child else { continue };
                if predefined.text()? == "Close Window" {
                    submenu.remove(&child)?;
                }
            }
        }
        app.set_menu(menu)?;
        Ok(())
    });

    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            load_github_review,
            load_github_patch_page,
            submit_github_review,
        reply_github_thread,
            update_github_comment,
            delete_github_comment,
            load_agent_review,
            submit_agent_review,
            config::load_appearance_settings,
            config::save_appearance_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running quak review");
}
