//! PostgreSQL driver backed by sqlx.

use sqlx::postgres::{PgConnectOptions, PgPool, PgPoolOptions, PgRow, PgSslMode};
use sqlx::{Column, Row, TypeInfo};
use std::time::{Duration, Instant};

use super::{
    CellEdit, ColumnInfo, ColumnMeta, ConnectionConfig, ConstraintInfo, DatabaseDriver, DbError,
    IndexInfo, QueryResult, SchemaInfo, SslMode, TableInfo, TableKind,
};

pub struct PostgresDriver {
    pool: PgPool,
    read_only: bool,
}

impl PostgresDriver {
    pub async fn connect(config: &ConnectionConfig) -> Result<Self, DbError> {
        let ssl_mode = match config.ssl_mode {
            SslMode::Disable => PgSslMode::Disable,
            SslMode::Allow => PgSslMode::Allow,
            SslMode::Prefer => PgSslMode::Prefer,
            SslMode::Require => PgSslMode::Require,
            SslMode::VerifyFull => PgSslMode::VerifyFull,
        };

        let mut opts = PgConnectOptions::new()
            .host(&config.host)
            .port(config.port)
            .database(&config.database)
            .username(&config.username)
            .ssl_mode(ssl_mode)
            .application_name("quak-db");
        if let Some(password) = &config.password {
            opts = opts.password(password);
        }

        let read_only = config.read_only;
        let pool = PgPoolOptions::new()
            .max_connections(4)
            .acquire_timeout(Duration::from_secs(5))
            .after_connect(move |conn, _meta| {
                Box::pin(async move {
                    if read_only {
                        sqlx::query("SET default_transaction_read_only = on")
                            .execute(conn)
                            .await?;
                    }
                    Ok(())
                })
            })
            .connect_with(opts)
            .await
            .map_err(|e| DbError::Connect(e.to_string()))?;

        Ok(Self { pool, read_only })
    }
}

/// Decode one cell to JSON. Type fidelity travels in `ColumnMeta.data_type`;
/// values stay JSON so every driver speaks the same bridge format.
fn cell_to_json(row: &PgRow, index: usize) -> serde_json::Value {
    use serde_json::Value;

    let type_name = row.columns()[index].type_info().name().to_owned();
    macro_rules! get {
        ($t:ty) => {
            match row.try_get::<Option<$t>, _>(index) {
                Ok(Some(v)) => return Value::from(v),
                Ok(None) => return Value::Null,
                Err(_) => {}
            }
        };
    }

    match type_name.as_str() {
        "BOOL" => get!(bool),
        "INT2" => get!(i16),
        "INT4" => get!(i32),
        "INT8" => get!(i64),
        "FLOAT4" => get!(f32),
        "FLOAT8" => get!(f64),
        "TEXT" | "VARCHAR" | "BPCHAR" | "NAME" | "CHAR" | "CITEXT" => get!(String),
        "JSON" | "JSONB" => get!(serde_json::Value),
        "UUID" => {
            match row.try_get::<Option<uuid::Uuid>, _>(index) {
                Ok(Some(v)) => return Value::String(v.to_string()),
                Ok(None) => return Value::Null,
                Err(_) => {}
            }
        }
        "TIMESTAMPTZ" => {
            if let Ok(v) =
                row.try_get::<Option<chrono::DateTime<chrono::Utc>>, _>(index)
            {
                return match v {
                    Some(t) => Value::String(t.to_rfc3339()),
                    None => Value::Null,
                };
            }
        }
        "TIMESTAMP" => {
            if let Ok(v) = row.try_get::<Option<chrono::NaiveDateTime>, _>(index) {
                return match v {
                    Some(t) => Value::String(t.format("%Y-%m-%d %H:%M:%S").to_string()),
                    None => Value::Null,
                };
            }
        }
        "DATE" => {
            if let Ok(v) = row.try_get::<Option<chrono::NaiveDate>, _>(index) {
                return match v {
                    Some(d) => Value::String(d.to_string()),
                    None => Value::Null,
                };
            }
        }
        "TIME" => {
            if let Ok(v) = row.try_get::<Option<chrono::NaiveTime>, _>(index) {
                return match v {
                    Some(t) => Value::String(t.to_string()),
                    None => Value::Null,
                };
            }
        }
        "NUMERIC" => {
            if let Ok(v) = row.try_get::<Option<rust_decimal::Decimal>, _>(index) {
                return match v {
                    // String, not float: never lose numeric precision.
                    Some(d) => Value::String(d.to_string()),
                    None => Value::Null,
                };
            }
        }
        "BYTEA" => {
            if let Ok(v) = row.try_get::<Option<Vec<u8>>, _>(index) {
                return match v {
                    Some(b) => Value::String(format!("\\x{}", hex(&b))),
                    None => Value::Null,
                };
            }
        }
        _ => {}
    }

    // Fallback: try the common shapes, else null. Unknown/custom types keep
    // their type name in ColumnMeta so the grid can still label them.
    if let Ok(Some(v)) = row.try_get::<Option<String>, _>(index) {
        return Value::String(v);
    }
    if let Ok(Some(v)) = row.try_get::<Option<f64>, _>(index) {
        return Value::from(v);
    }
    if let Ok(Some(v)) = row.try_get::<Option<i64>, _>(index) {
        return Value::from(v);
    }
    Value::Null
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Encode a JSON edit value as a SQL literal.
/// shortcut: literals instead of bound parameters — parameterizing needs the
/// column's OID for correct casts; revisit if edits ever carry untrusted input.
fn json_to_sql_literal(v: &serde_json::Value) -> String {
    match v {
        serde_json::Value::Null => "NULL".into(),
        serde_json::Value::Bool(b) => b.to_string().to_uppercase(),
        serde_json::Value::Number(n) => n.to_string(),
        serde_json::Value::String(s) => format!("'{}'", s.replace('\'', "''")),
        other => format!("'{}'::jsonb", other.to_string().replace('\'', "''")),
    }
}

fn quote_ident(s: &str) -> String {
    format!("\"{}\"", s.replace('"', "\"\""))
}

#[async_trait::async_trait]
impl DatabaseDriver for PostgresDriver {
    async fn ping(&self) -> Result<f64, DbError> {
        let start = Instant::now();
        sqlx::query("SELECT 1")
            .execute(&self.pool)
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;
        Ok(start.elapsed().as_secs_f64() * 1000.0)
    }

    async fn run_query(&self, sql: &str, limit: u32) -> Result<QueryResult, DbError> {
        let start = Instant::now();
        let mut stream = sqlx::query(sql).fetch(&self.pool);
        use futures_util::TryStreamExt;

        let mut columns: Vec<ColumnMeta> = Vec::new();
        let mut rows = Vec::new();
        let mut truncated = false;

        while let Some(row) = stream
            .try_next()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?
        {
            if columns.is_empty() {
                columns = row
                    .columns()
                    .iter()
                    .map(|c| ColumnMeta {
                        name: c.name().to_owned(),
                        data_type: c.type_info().name().to_lowercase(),
                    })
                    .collect();
            }
            if rows.len() >= limit as usize {
                truncated = true;
                break;
            }
            rows.push(
                (0..row.len())
                    .map(|i| cell_to_json(&row, i))
                    .collect::<Vec<_>>(),
            );
        }

        Ok(QueryResult {
            row_count: rows.len(),
            columns,
            rows,
            duration_ms: start.elapsed().as_secs_f64() * 1000.0,
            truncated,
        })
    }

    async fn list_schemas(&self) -> Result<Vec<SchemaInfo>, DbError> {
        let rows = sqlx::query(
            "SELECT schema_name FROM information_schema.schemata \
             WHERE schema_name NOT LIKE 'pg\\_%' AND schema_name <> 'information_schema' \
             ORDER BY schema_name",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .iter()
            .map(|r| SchemaInfo {
                name: r.get::<String, _>("schema_name"),
            })
            .collect())
    }

    async fn list_tables(&self, schema: &str) -> Result<Vec<TableInfo>, DbError> {
        let rows = sqlx::query(
            "SELECT c.relname AS name, c.relkind::text AS relkind, \
                    c.reltuples::bigint AS row_estimate, \
                    pg_total_relation_size(c.oid) AS total_bytes \
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace \
             WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'v', 'm', 'f') \
             ORDER BY c.relname",
        )
        .bind(schema)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .iter()
            .map(|r| TableInfo {
                schema: schema.to_owned(),
                name: r.get("name"),
                kind: TableKind::from_relkind(r.get("relkind")),
                row_estimate: r.get("row_estimate"),
                total_bytes: r.get("total_bytes"),
            })
            .collect())
    }

    async fn list_columns(&self, schema: &str, table: &str) -> Result<Vec<ColumnInfo>, DbError> {
        let rows = sqlx::query(
            "SELECT a.attname AS name, t.typname AS data_type, NOT a.attnotnull AS nullable, \
                    pg_get_expr(d.adbin, d.adrelid) AS default, \
                    EXISTS (SELECT 1 FROM pg_index i \
                            WHERE i.indrelid = a.attrelid AND i.indisprimary \
                              AND a.attnum = ANY(i.indkey)) AS is_pk, \
                    EXISTS (SELECT 1 FROM pg_constraint con \
                            WHERE con.conrelid = a.attrelid AND con.contype = 'f' \
                              AND a.attnum = ANY(con.conkey)) AS is_fk \
             FROM pg_attribute a \
             JOIN pg_class c ON c.oid = a.attrelid \
             JOIN pg_namespace n ON n.oid = c.relnamespace \
             JOIN pg_type t ON t.oid = a.atttypid \
             LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum \
             WHERE n.nspname = $1 AND c.relname = $2 AND a.attnum > 0 AND NOT a.attisdropped \
             ORDER BY a.attnum",
        )
        .bind(schema)
        .bind(table)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .iter()
            .map(|r| ColumnInfo {
                name: r.get("name"),
                data_type: r.get("data_type"),
                nullable: r.get("nullable"),
                default: r.get("default"),
                is_pk: r.get("is_pk"),
                is_fk: r.get("is_fk"),
            })
            .collect())
    }

    async fn list_indexes(&self, schema: &str, table: &str) -> Result<Vec<IndexInfo>, DbError> {
        let rows = sqlx::query(
            "SELECT ci.relname AS name, am.amname AS method, ix.indisunique AS is_unique, \
                    pg_relation_size(ix.indexrelid) AS size_bytes, \
                    pg_get_indexdef(ix.indexrelid) AS definition \
             FROM pg_index ix \
             JOIN pg_class ci ON ci.oid = ix.indexrelid \
             JOIN pg_class ct ON ct.oid = ix.indrelid \
             JOIN pg_namespace ns ON ns.oid = ct.relnamespace \
             JOIN pg_am am ON am.oid = ci.relam \
             WHERE ns.nspname = $1 AND ct.relname = $2 \
             ORDER BY ci.relname",
        )
        .bind(schema)
        .bind(table)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .iter()
            .map(|r| IndexInfo {
                name: r.get("name"),
                method: r.get("method"),
                unique: r.get("is_unique"),
                size_bytes: r.get("size_bytes"),
                definition: r.get("definition"),
            })
            .collect())
    }

    async fn list_constraints(
        &self,
        schema: &str,
        table: &str,
    ) -> Result<Vec<ConstraintInfo>, DbError> {
        let rows = sqlx::query(
            "SELECT con.conname AS name, \
                    CASE con.contype WHEN 'p' THEN 'primary' WHEN 'f' THEN 'foreign' \
                                     WHEN 'u' THEN 'unique' WHEN 'c' THEN 'check' END AS kind, \
                    pg_get_constraintdef(con.oid) AS definition \
             FROM pg_constraint con \
             JOIN pg_class c ON c.oid = con.conrelid \
             JOIN pg_namespace n ON n.oid = c.relnamespace \
             WHERE n.nspname = $1 AND c.relname = $2 \
             ORDER BY con.conname",
        )
        .bind(schema)
        .bind(table)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DbError::Query(e.to_string()))?;

        Ok(rows
            .iter()
            .map(|r| ConstraintInfo {
                name: r.get("name"),
                kind: r.get("kind"),
                definition: r.get("definition"),
            })
            .collect())
    }

    async fn get_ddl(&self, schema: &str, table: &str) -> Result<String, DbError> {
        let columns = self.list_columns(schema, table).await?;
        let constraints = self.list_constraints(schema, table).await?;
        let indexes = self.list_indexes(schema, table).await?;

        let mut ddl = format!("CREATE TABLE {}.{} (\n", quote_ident(schema), quote_ident(table));
        let mut lines: Vec<String> = columns
            .iter()
            .map(|c| {
                let mut line = format!("  {} {}", quote_ident(&c.name), c.data_type);
                if !c.nullable {
                    line.push_str(" NOT NULL");
                }
                if let Some(d) = &c.default {
                    line.push_str(&format!(" DEFAULT {d}"));
                }
                line
            })
            .collect();
        for c in &constraints {
            lines.push(format!(
                "  CONSTRAINT {} {}",
                quote_ident(&c.name),
                c.definition
            ));
        }
        ddl.push_str(&lines.join(",\n"));
        ddl.push_str("\n);\n");

        for idx in indexes.iter().filter(|i| i.method != "primary") {
            ddl.push('\n');
            ddl.push_str(&idx.definition);
            ddl.push(';');
        }
        Ok(ddl)
    }

    async fn explain(&self, sql: &str, analyze: bool) -> Result<serde_json::Value, DbError> {
        let prefix = if analyze {
            "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) "
        } else {
            "EXPLAIN (FORMAT JSON) "
        };
        // EXPLAIN ANALYZE executes the statement; block it on read-only
        // connections only for writes — the read_only GUC already guards that.
        let plan: serde_json::Value = sqlx::query_scalar(&format!("{prefix}{sql}"))
            .fetch_one(&self.pool)
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;
        Ok(plan)
    }

    async fn apply_edits(&self, edits: &[CellEdit]) -> Result<u64, DbError> {
        if self.read_only {
            return Err(DbError::Query(
                "connection is read-only; edits are disabled".into(),
            ));
        }
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

        let mut affected = 0u64;
        for edit in edits {
            let sql = format!(
                "UPDATE {}.{} SET {} = {} WHERE {} = {}",
                quote_ident(&edit.schema),
                quote_ident(&edit.table),
                quote_ident(&edit.column),
                json_to_sql_literal(&edit.value),
                quote_ident(&edit.pk_column),
                json_to_sql_literal(&edit.pk_value),
            );
            let result = sqlx::query(&sql)
                .execute(&mut *tx)
                .await
                .map_err(|e| DbError::Query(e.to_string()))?;
            affected += result.rows_affected();
        }

        tx.commit()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;
        Ok(affected)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::ConnectionConfig;

    fn test_config() -> ConnectionConfig {
        ConnectionConfig {
            id: "smoke".into(),
            name: "smoke".into(),
            host: "localhost".into(),
            port: 5432,
            database: "postgres".into(),
            username: "postgres".into(),
            password: Some("postgres".into()),
            ssl_mode: crate::db::SslMode::Disable,
            read_only: false,
            env_tag: None,
        }
    }

    #[tokio::test]
    async fn smoke_connect_and_list_tables() {
        for mode in [crate::db::SslMode::Disable, crate::db::SslMode::Prefer] {
            let mut cfg = test_config();
            cfg.ssl_mode = mode;
            let driver = PostgresDriver::connect(&cfg).await.expect("connect");
            let tables = driver.list_tables("public").await.expect("list_tables");
            assert!(tables.iter().any(|t| t.name == "users"), "users table missing: {tables:?}");
        }
    }
}
