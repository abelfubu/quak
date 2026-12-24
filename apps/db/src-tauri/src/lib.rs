pub mod config;
pub mod db;
pub mod integration;
pub mod suite_config;

use db::{
    CellEdit, ColumnInfo, ConnectionConfig, ConstraintInfo, DatabaseDriver, IndexInfo, QueryResult,
    RowDelete, RowInsert, SchemaInfo, TableInfo, create_driver,
};
pub use db::{QueryOptions, QueryRequest, QueryService};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::Mutex;

/// Live driver instances keyed by connection id.
#[derive(Default)]
struct AppState {
    drivers: Mutex<HashMap<String, Arc<dyn DatabaseDriver>>>,
}

impl AppState {
    async fn driver(&self, id: &str) -> Result<Arc<dyn DatabaseDriver>, String> {
        self.drivers
            .lock()
            .await
            .get(id)
            .cloned()
            .ok_or_else(|| format!("not connected: {id}"))
    }
}

/// Load connections from the shared quak/db.yml store.
#[tauri::command]
fn load_connection_config() -> Result<config::LoadedConfig, String> {
    config::load_connection_config()
}

#[tauri::command]
fn save_connection(config: ConnectionConfig) -> Result<config::LoadedConfig, String> {
    suite_config::save_ui_connection(config)
}

#[tauri::command]
fn remove_connection(id: String) -> Result<config::LoadedConfig, String> {
    suite_config::remove_ui_connection(&id)
}

#[tauri::command]
fn load_suite_settings() -> Result<suite_config::SuiteSettings, String> {
    suite_config::load_suite_settings()
}

#[tauri::command]
fn save_suite_settings(
    settings: suite_config::SuiteSettings,
) -> Result<suite_config::SuiteSettings, String> {
    suite_config::save_suite_settings(settings)
}

#[tauri::command]
async fn connect(
    state: tauri::State<'_, AppState>,
    config: ConnectionConfig,
) -> Result<String, String> {
    let driver = create_driver(config.clone()).await?;
    let id = config.id.clone();
    state.drivers.lock().await.insert(id.clone(), driver);
    Ok(id)
}

#[tauri::command]
async fn disconnect(state: tauri::State<'_, AppState>, id: String) -> Result<(), String> {
    state.drivers.lock().await.remove(&id);
    Ok(())
}

/// Latency check without saving a connection (connection manager "t").
#[tauri::command]
async fn test_connection(config: ConnectionConfig) -> Result<f64, String> {
    let driver = create_driver(config).await?;
    let ms = driver.ping().await?;
    Ok(ms)
}

#[tauri::command]
async fn ping(state: tauri::State<'_, AppState>, id: String) -> Result<f64, String> {
    Ok(state.driver(&id).await?.ping().await?)
}

#[tauri::command]
async fn run_query(
    state: tauri::State<'_, AppState>,
    id: String,
    sql: String,
    limit: u32,
) -> Result<QueryResult, String> {
    Ok(state.driver(&id).await?.run_query(&sql, limit).await?)
}

#[tauri::command]
async fn list_schemas(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<Vec<SchemaInfo>, String> {
    Ok(state.driver(&id).await?.list_schemas().await?)
}

#[tauri::command]
async fn list_tables(
    state: tauri::State<'_, AppState>,
    id: String,
    schema: String,
) -> Result<Vec<TableInfo>, String> {
    Ok(state.driver(&id).await?.list_tables(&schema).await?)
}

#[tauri::command]
async fn list_columns(
    state: tauri::State<'_, AppState>,
    id: String,
    schema: String,
    table: String,
) -> Result<Vec<ColumnInfo>, String> {
    Ok(state
        .driver(&id)
        .await?
        .list_columns(&schema, &table)
        .await?)
}

#[tauri::command]
async fn list_indexes(
    state: tauri::State<'_, AppState>,
    id: String,
    schema: String,
    table: String,
) -> Result<Vec<IndexInfo>, String> {
    Ok(state
        .driver(&id)
        .await?
        .list_indexes(&schema, &table)
        .await?)
}

#[tauri::command]
async fn list_constraints(
    state: tauri::State<'_, AppState>,
    id: String,
    schema: String,
    table: String,
) -> Result<Vec<ConstraintInfo>, String> {
    Ok(state
        .driver(&id)
        .await?
        .list_constraints(&schema, &table)
        .await?)
}

#[tauri::command]
async fn get_ddl(
    state: tauri::State<'_, AppState>,
    id: String,
    schema: String,
    table: String,
) -> Result<String, String> {
    Ok(state.driver(&id).await?.get_ddl(&schema, &table).await?)
}

#[tauri::command]
async fn explain(
    state: tauri::State<'_, AppState>,
    id: String,
    sql: String,
    analyze: bool,
) -> Result<serde_json::Value, String> {
    Ok(state.driver(&id).await?.explain(&sql, analyze).await?)
}

#[tauri::command]
async fn apply_edits(
    state: tauri::State<'_, AppState>,
    id: String,
    edits: Vec<CellEdit>,
    deletions: Option<Vec<RowDelete>>,
    inserts: Option<Vec<RowInsert>>,
) -> Result<u64, String> {
    Ok(state
        .driver(&id)
        .await?
        .apply_edits(
            &edits,
            deletions.as_deref().unwrap_or(&[]),
            inserts.as_deref().unwrap_or(&[]),
        )
        .await?)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            load_connection_config,
            save_connection,
            remove_connection,
            load_suite_settings,
            save_suite_settings,
            connect,
            disconnect,
            test_connection,
            ping,
            run_query,
            list_schemas,
            list_tables,
            list_columns,
            list_indexes,
            list_constraints,
            get_ddl,
            explain,
            apply_edits,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
