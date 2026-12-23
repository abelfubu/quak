mod browser;
pub mod browser_backend;
pub mod browser_server;
mod config;
mod github;
mod review_app;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .manage(github::DetailCache::default())
        .invoke_handler(tauri::generate_handler![
            config::load_review_config,
            config::load_appearance_settings,
            config::save_appearance_settings,
            github::github_user,
            github::github_accounts,
            github::github_switch_account,
            github::search_prs,
            github::approve_pr,
            github::submit_review,
            github::review_reply,
            github::list_labels,
            github::add_labels,
            github::list_reviewers,
            github::request_reviewers,
            github::assign_self,
            github::mark_pr_ready,
            github::merge_pr,
            browser::open_pr,
            review_app::open_quak_review,
        ])
        .run(tauri::generate_context!())
        .expect("error while running quak gh");
}
