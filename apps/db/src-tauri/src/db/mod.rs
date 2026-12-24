//! Database driver abstraction.
//!
//! `DatabaseDriver` is the seam that keeps Quak db multi-database: the
//! frontend only ever sees these serde types over the Tauri bridge, so a
//! new database (MySQL, SQLite…) is a new impl, not a refactor.

pub mod postgres;

use crate::config::load_connection_config;
use serde::{Deserialize, Serialize};
use std::sync::Arc;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DatabaseEngine {
    #[default]
    Postgres,
    Mysql,
    Sqlite,
}

impl DatabaseEngine {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Postgres => "postgres",
            Self::Mysql => "mysql",
            Self::Sqlite => "sqlite",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionConfig {
    pub id: String,
    #[serde(default)]
    pub engine: DatabaseEngine,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub database: String,
    pub username: String,
    /// In-memory only for now; moves to the OS keychain before release.
    pub password: Option<String>,
    pub ssl_mode: SslMode,
    pub read_only: bool,
    pub env_tag: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SslMode {
    Disable,
    Allow,
    Prefer,
    Require,
    VerifyFull,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ColumnMeta {
    pub name: String,
    /// Database-native type name, e.g. "int4", "jsonb", "timestamptz".
    pub data_type: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryResult {
    pub columns: Vec<ColumnMeta>,
    /// Cell values as JSON; type fidelity carried by `columns[i].data_type`.
    pub rows: Vec<Vec<serde_json::Value>>,
    pub row_count: usize,
    pub duration_ms: f64,
    /// True when the row limit cut the result short.
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SchemaInfo {
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableInfo {
    pub schema: String,
    pub name: String,
    pub kind: TableKind,
    /// User-column count, loaded with the table list in one catalog query.
    pub column_count: i64,
    pub row_estimate: i64,
    pub total_bytes: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TableKind {
    Table,
    PartitionedTable,
    View,
    MaterializedView,
    ForeignTable,
}

impl TableKind {
    pub fn from_relkind(relkind: &str) -> Self {
        match relkind {
            "p" => TableKind::PartitionedTable,
            "v" => TableKind::View,
            "m" => TableKind::MaterializedView,
            "f" => TableKind::ForeignTable,
            _ => TableKind::Table,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ColumnInfo {
    pub name: String,
    pub data_type: String,
    pub nullable: bool,
    pub default: Option<String>,
    pub is_pk: bool,
    pub is_fk: bool,
    pub is_generated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexInfo {
    pub name: String,
    pub method: String,
    pub unique: bool,
    pub size_bytes: i64,
    pub definition: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConstraintInfo {
    pub name: String,
    /// "primary" | "foreign" | "unique" | "check"
    pub kind: String,
    pub definition: String,
}

/// One staged cell mutation from the pending-edits store.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CellEdit {
    pub schema: String,
    pub table: String,
    pub pk_column: String,
    pub pk_value: serde_json::Value,
    pub column: String,
    /// Native target type; required to encode json vs jsonb correctly.
    pub data_type: String,
    pub value: serde_json::Value,
}

/// One staged row deletion from the pending-edits store.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RowDelete {
    pub schema: String,
    pub table: String,
    pub pk_column: String,
    pub pk_value: serde_json::Value,
}

/// One value supplied by a staged row insertion. Omitted columns use defaults.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InsertValue {
    pub column: String,
    pub data_type: String,
    pub value: serde_json::Value,
}

/// One staged row insertion from the pending-edits store.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RowInsert {
    pub schema: String,
    pub table: String,
    pub values: Vec<InsertValue>,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct QueryOptions {
    /// Execute inside a real database read-only transaction.
    pub read_only: bool,
    /// Server-side statement timeout in milliseconds. Zero disables it.
    pub statement_timeout_ms: u64,
    /// Server-side lock timeout in milliseconds. Zero disables it.
    pub lock_timeout_ms: u64,
}

#[derive(Debug, Clone)]
pub struct QueryRequest {
    pub connection_id: String,
    pub sql: String,
    pub limit: u32,
    pub options: QueryOptions,
}

/// Shared application service for CLI, Tauri, and a future daemon.
pub struct QueryService;

impl QueryService {
    pub async fn execute(&self, request: QueryRequest) -> Result<QueryResult, DbError> {
        if request.connection_id.trim().is_empty() || request.sql.trim().is_empty() {
            return Err(DbError::Query("connection id and SQL are required".into()));
        }
        let config = load_connection_config()
            .map_err(|error| DbError::Config(error.to_string()))?
            .connections
            .into_iter()
            .find(|connection| connection.id == request.connection_id)
            .ok_or_else(|| DbError::NotConnected(request.connection_id.clone()))?;
        let driver = create_driver(config).await?;
        driver
            .run_query_with_options(&request.sql, request.limit, request.options)
            .await
    }
}

/// Construct the driver for one configured connection.
pub async fn create_driver(config: ConnectionConfig) -> Result<Arc<dyn DatabaseDriver>, DbError> {
    match config.engine {
        DatabaseEngine::Postgres => {
            let driver = postgres::PostgresDriver::connect(&config).await?;
            Ok(Arc::new(driver))
        }
        engine => Err(DbError::Unsupported(engine.as_str().to_owned())),
    }
}

#[derive(Debug, thiserror::Error)]
pub enum DbError {
    #[error("connection failed: {0}")]
    Connect(String),
    #[error("query failed: {0}")]
    Query(String),
    #[error("not connected: {0}")]
    NotConnected(String),
    #[error("unsupported database engine: {0}")]
    Unsupported(String),
    #[error("configuration error: {0}")]
    Config(String),
}

// Tauri commands need errors as strings across the bridge.
impl From<DbError> for String {
    fn from(e: DbError) -> Self {
        e.to_string()
    }
}

#[async_trait::async_trait]
pub trait DatabaseDriver: Send + Sync {
    /// Round-trip latency in milliseconds (connection manager "ping").
    async fn ping(&self) -> Result<f64, DbError>;

    /// Run arbitrary SQL. `limit` caps returned rows (grid default 250).
    async fn run_query(&self, sql: &str, limit: u32) -> Result<QueryResult, DbError>;
    async fn run_query_with_options(
        &self,
        sql: &str,
        limit: u32,
        options: QueryOptions,
    ) -> Result<QueryResult, DbError>;

    async fn list_schemas(&self) -> Result<Vec<SchemaInfo>, DbError>;
    async fn list_tables(&self, schema: &str) -> Result<Vec<TableInfo>, DbError>;
    async fn list_columns(&self, schema: &str, table: &str) -> Result<Vec<ColumnInfo>, DbError>;
    async fn list_indexes(&self, schema: &str, table: &str) -> Result<Vec<IndexInfo>, DbError>;
    async fn list_constraints(
        &self,
        schema: &str,
        table: &str,
    ) -> Result<Vec<ConstraintInfo>, DbError>;
    /// Reconstructed CREATE TABLE (+ indexes) for the DDL tab.
    async fn get_ddl(&self, schema: &str, table: &str) -> Result<String, DbError>;

    /// EXPLAIN (FORMAT JSON), optionally ANALYZE. Returns the raw plan JSON.
    async fn explain(&self, sql: &str, analyze: bool) -> Result<serde_json::Value, DbError>;

    /// Apply staged cell edits, row deletions, and row insertions as one
    /// transaction. Inserts return database-generated values.
    async fn apply_edits(
        &self,
        edits: &[CellEdit],
        deletions: &[RowDelete],
        insertions: &[RowInsert],
    ) -> Result<u64, DbError>;
}
