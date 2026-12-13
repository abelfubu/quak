mod github;

#[tauri::command]
async fn load_github_review(repo: String, number: u64) -> Result<github::GithubReview, String> {
    tauri::async_runtime::spawn_blocking(move || github::load_github_review(&repo, number))
        .await
        .map_err(|error| format!("GitHub review task failed: {error}"))?
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_deep_link::init())
        .invoke_handler(tauri::generate_handler![load_github_review])
        .run(tauri::generate_context!())
        .expect("error while running quak review");
}
