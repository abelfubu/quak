#[cfg_attr(mobile, tauri::mobile_entry_point)]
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
                if predefined.text()? == "Close Window" { submenu.remove(&child)?; }
            }
        }
        app.set_menu(menu)?;
        Ok(())
    });

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .run(tauri::generate_context!())
        .expect("error while running Quak HTTP");
}
