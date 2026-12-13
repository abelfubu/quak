#[tauri::command]
pub async fn open_pr(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only HTTPS pull request URLs are allowed".into());
    }
    #[cfg(target_os = "macos")]
    let mut command = tokio::process::Command::new("open");
    #[cfg(target_os = "linux")]
    let mut command = tokio::process::Command::new("xdg-open");
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = tokio::process::Command::new("cmd");
        command.args(["/C", "start"]);
        command
    };
    command
        .arg(url)
        .status()
        .await
        .map_err(|error| error.to_string())?;
    Ok(())
}
