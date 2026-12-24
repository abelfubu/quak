//! PostgreSQL driver backed by sqlx.

use futures_util::TryStreamExt;
use sqlx::postgres::{PgConnectOptions, PgPool, PgPoolOptions, PgRow, PgSslMode};
use sqlx::{Column, Row, TypeInfo, ValueRef};
use std::time::{Duration, Instant};

use super::{
    CellEdit, ColumnInfo, ColumnMeta, ConnectionConfig, ConstraintInfo, DatabaseDriver, DbError,
    IndexInfo, QueryOptions, QueryResult, RowDelete, RowInsert, SchemaInfo, SslMode, TableInfo,
    TableKind,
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
fn cell_to_json(row: &PgRow, index: usize) -> Result<serde_json::Value, DbError> {
    use serde_json::Value;

    // Check null before type decoding so custom types can still contain NULL.
    if row
        .try_get_raw(index)
        .map_err(|e| DbError::Query(e.to_string()))?
        .is_null()
    {
        return Ok(Value::Null);
    }

    let type_name = row.columns()[index].type_info().name().to_owned();
    macro_rules! get {
        ($t:ty) => {
            match row.try_get::<$t, _>(index) {
                Ok(v) => return Ok(Value::from(v)),
                Err(_) => {}
            }
        };
    }

    match type_name.as_str() {
        "BOOL" => get!(bool),
        "INT2" => get!(i16),
        "INT4" => get!(i32),
        // String, not a JS number: preserve every 64-bit key exactly.
        "INT8" => {
            if let Ok(v) = row.try_get::<i64, _>(index) {
                return Ok(Value::String(v.to_string()));
            }
        }
        "FLOAT4" => get!(f32),
        "FLOAT8" => get!(f64),
        "TEXT" | "VARCHAR" | "BPCHAR" | "NAME" | "CHAR" | "CITEXT" => get!(String),
        "JSON" | "JSONB" => get!(serde_json::Value),
        "UUID" => {
            if let Ok(v) = row.try_get::<uuid::Uuid, _>(index) {
                return Ok(Value::String(v.to_string()));
            }
        }
        "TIMESTAMPTZ" => {
            if let Ok(t) = row.try_get::<chrono::DateTime<chrono::Utc>, _>(index) {
                return Ok(Value::String(t.to_rfc3339()));
            }
        }
        "TIMESTAMP" => {
            if let Ok(t) = row.try_get::<chrono::NaiveDateTime, _>(index) {
                return Ok(Value::String(t.format("%Y-%m-%d %H:%M:%S").to_string()));
            }
        }
        "DATE" => {
            if let Ok(d) = row.try_get::<chrono::NaiveDate, _>(index) {
                return Ok(Value::String(d.to_string()));
            }
        }
        "TIME" => {
            if let Ok(t) = row.try_get::<chrono::NaiveTime, _>(index) {
                return Ok(Value::String(t.to_string()));
            }
        }
        "NUMERIC" => {
            if let Ok(d) = row.try_get::<rust_decimal::Decimal, _>(index) {
                // String, not float: never lose numeric precision.
                return Ok(Value::String(d.to_string()));
            }
        }
        "BYTEA" => {
            if let Ok(b) = row.try_get::<Vec<u8>, _>(index) {
                return Ok(Value::String(format!("\\x{}", hex(&b))));
            }
        }
        _ => {}
    }

    // Never disguise an unsupported value as SQL NULL.
    if let Ok(v) = row.try_get::<String, _>(index) {
        return Ok(Value::String(v));
    }
    if let Ok(v) = row.try_get::<f64, _>(index) {
        return Ok(Value::from(v));
    }
    if let Ok(v) = row.try_get::<i64, _>(index) {
        return Ok(Value::String(v.to_string()));
    }
    Err(DbError::Query(format!(
        "unsupported PostgreSQL type {type_name} for column {}",
        row.columns()[index].name()
    )))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn insert_sql(insert: &RowInsert) -> Result<String, DbError> {
    let table = format!(
        "{}.{}",
        quote_ident(&insert.schema),
        quote_ident(&insert.table)
    );
    if insert.values.is_empty() {
        return Ok(format!("INSERT INTO {table} DEFAULT VALUES RETURNING *"));
    }
    let columns = insert
        .values
        .iter()
        .map(|value| quote_ident(&value.column))
        .collect::<Vec<_>>()
        .join(", ");
    let values = insert
        .values
        .iter()
        .map(|value| json_to_sql_literal(&value.value, &value.data_type))
        .collect::<Result<Vec<_>, _>>()?
        .join(", ");
    Ok(format!(
        "INSERT INTO {table} ({columns}) VALUES ({values}) RETURNING *"
    ))
}

/// Encode a JSON edit value as a SQL literal.
/// shortcut: literals instead of bound parameters — parameterizing needs the
/// column's OID for correct casts; revisit if edits ever carry untrusted input.
fn json_to_sql_literal(v: &serde_json::Value, data_type: &str) -> Result<String, DbError> {
    let json_type =
        data_type.eq_ignore_ascii_case("json") || data_type.eq_ignore_ascii_case("jsonb");
    if json_type && !v.is_null() {
        return Ok(format!(
            "'{}'::{}",
            v.to_string().replace('\'', "''"),
            data_type.to_lowercase()
        ));
    }
    match v {
        serde_json::Value::Null => Ok("NULL".into()),
        serde_json::Value::Bool(b) => Ok(b.to_string().to_uppercase()),
        serde_json::Value::Number(n) => Ok(n.to_string()),
        serde_json::Value::String(s) => Ok(format!("'{}'", s.replace('\'', "''"))),
        _ => Err(DbError::Query(format!(
            "structured value requires a json/jsonb column, not {data_type}"
        ))),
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
                    .collect::<Result<Vec<_>, _>>()?,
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

    async fn run_query_with_options(
        &self,
        sql: &str,
        limit: u32,
        options: QueryOptions,
    ) -> Result<QueryResult, DbError> {
        let start = Instant::now();
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;
        if options.read_only {
            sqlx::query("SET TRANSACTION READ ONLY")
                .execute(&mut *tx)
                .await
                .map_err(|e| DbError::Query(e.to_string()))?;
        }
        for (name, value) in [
            ("statement_timeout", options.statement_timeout_ms),
            ("lock_timeout", options.lock_timeout_ms),
        ] {
            sqlx::query("SELECT set_config($1, $2, true)")
                .bind(name)
                .bind(value.to_string())
                .execute(&mut *tx)
                .await
                .map_err(|e| DbError::Query(e.to_string()))?;
        }

        let mut stream = sqlx::query(sql).fetch(&mut *tx);
        let mut columns = Vec::new();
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
                    .collect::<Result<Vec<_>, _>>()?,
            );
        }
        drop(stream);
        tx.commit()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;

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
                    (SELECT COUNT(*) FROM pg_attribute a \
                     WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS column_count, \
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
                column_count: r.get("column_count"),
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
                              AND a.attnum = ANY(con.conkey)) AS is_fk, \
                    (a.attgenerated <> '' OR a.attidentity <> '') AS is_generated \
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
                is_generated: r.get("is_generated"),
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

        let mut ddl = format!(
            "CREATE TABLE {}.{} (\n",
            quote_ident(schema),
            quote_ident(table)
        );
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
        // ANALYZE executes the statement. Always roll back so explaining an
        // INSERT/UPDATE/DELETE never persists its changes.
        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;
        let plan: serde_json::Value = sqlx::query_scalar(&format!("{prefix}{sql}"))
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;
        tx.rollback()
            .await
            .map_err(|e| DbError::Query(e.to_string()))?;
        Ok(plan)
    }

    async fn apply_edits(
        &self,
        edits: &[CellEdit],
        deletions: &[RowDelete],
        insertions: &[RowInsert],
    ) -> Result<u64, DbError> {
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
                json_to_sql_literal(&edit.value, &edit.data_type)?,
                quote_ident(&edit.pk_column),
                json_to_sql_literal(&edit.pk_value, "")?,
            );
            let result = sqlx::query(&sql)
                .execute(&mut *tx)
                .await
                .map_err(|e| DbError::Query(e.to_string()))?;
            if result.rows_affected() != 1 {
                return Err(DbError::Query(format!(
                    "edit on {}.{} affected {} rows; expected exactly 1; transaction rolled back",
                    edit.schema,
                    edit.table,
                    result.rows_affected()
                )));
            }
            affected += 1;
        }
        for deletion in deletions {
            let sql = format!(
                "DELETE FROM {}.{} WHERE {} = {}",
                quote_ident(&deletion.schema),
                quote_ident(&deletion.table),
                quote_ident(&deletion.pk_column),
                json_to_sql_literal(&deletion.pk_value, "")?,
            );
            let result = sqlx::query(&sql)
                .execute(&mut *tx)
                .await
                .map_err(|e| DbError::Query(e.to_string()))?;
            if result.rows_affected() != 1 {
                return Err(DbError::Query(format!(
                    "delete on {}.{} affected {} rows; expected exactly 1; transaction rolled back",
                    deletion.schema,
                    deletion.table,
                    result.rows_affected()
                )));
            }
            affected += 1;
        }

        for insertion in insertions {
            sqlx::query(&insert_sql(insertion)?)
                .fetch_one(&mut *tx)
                .await
                .map_err(|e| DbError::Query(e.to_string()))?;
            affected += 1;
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
    use crate::db::{ConnectionConfig, DatabaseEngine};

    fn test_config() -> ConnectionConfig {
        ConnectionConfig {
            id: "smoke".into(),
            engine: DatabaseEngine::Postgres,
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

    #[test]
    fn edit_literals_preserve_types_and_escape_strings() {
        assert_eq!(
            json_to_sql_literal(&serde_json::json!(null), "text").unwrap(),
            "NULL"
        );
        assert_eq!(
            json_to_sql_literal(&serde_json::json!(true), "bool").unwrap(),
            "TRUE"
        );
        assert_eq!(
            json_to_sql_literal(&serde_json::json!(42), "int4").unwrap(),
            "42"
        );
        assert_eq!(
            json_to_sql_literal(&serde_json::json!("customer's"), "text").unwrap(),
            "'customer''s'"
        );
        assert_eq!(
            json_to_sql_literal(&serde_json::json!({"paid": true}), "json").unwrap(),
            "'{\"paid\":true}'::json"
        );
        assert_eq!(
            json_to_sql_literal(&serde_json::json!("paid"), "jsonb").unwrap(),
            "'\"paid\"'::jsonb"
        );
        assert!(json_to_sql_literal(&serde_json::json!({"x": 1}), "text").is_err());
    }

    #[test]
    fn identifiers_are_quoted() {
        assert_eq!(quote_ident("odd\"table"), "\"odd\"\"table\"");
    }

    #[test]
    fn inserts_quote_values_and_support_database_defaults() {
        let insert = RowInsert {
            schema: "public".into(),
            table: "odd\"table".into(),
            values: vec![crate::db::InsertValue {
                column: "customer's".into(),
                data_type: "text".into(),
                value: serde_json::json!(" customer's "),
            }],
        };
        assert_eq!(
            insert_sql(&insert).unwrap(),
            "INSERT INTO \"public\".\"odd\"\"table\" (\"customer's\") VALUES (' customer''s ') RETURNING *"
        );
        assert_eq!(
            insert_sql(&RowInsert {
                schema: "public".into(),
                table: "users".into(),
                values: vec![]
            })
            .unwrap(),
            "INSERT INTO \"public\".\"users\" DEFAULT VALUES RETURNING *"
        );
    }

    #[tokio::test]
    async fn pending_edits_are_atomic_and_preserve_large_keys() {
        let driver = PostgresDriver::connect(&test_config())
            .await
            .expect("connect");
        let table = format!("quak_edit_test_{}", std::process::id());
        let quoted = quote_ident(&table);
        sqlx::query(&format!("DROP TABLE IF EXISTS public.{quoted}"))
            .execute(&driver.pool)
            .await
            .expect("clean old test table");
        sqlx::query(&format!(
            "CREATE TABLE public.{quoted} (id BIGINT PRIMARY KEY, note TEXT DEFAULT 'default note', payload JSON)"
        ))
        .execute(&driver.pool)
        .await
        .expect("create test table");
        sqlx::query(&format!(
            "INSERT INTO public.{quoted} VALUES \
             (9007199254740993, 'original', '{{\"state\":\"old\"}}'::json), \
             (2, 'second', 'null'::json)"
        ))
        .execute(&driver.pool)
        .await
        .expect("seed test table");

        let edit = |id: i64, column: &str, data_type: &str, value: serde_json::Value| CellEdit {
            schema: "public".into(),
            table: table.clone(),
            pk_column: "id".into(),
            pk_value: serde_json::json!(id.to_string()),
            column: column.into(),
            data_type: data_type.into(),
            value,
        };

        let delete = |id: i64| RowDelete {
            schema: "public".into(),
            table: table.clone(),
            pk_column: "id".into(),
            pk_value: serde_json::json!(id.to_string()),
        };

        // The missing second key must roll back the valid first update.
        let error = driver
            .apply_edits(
                &[edit(
                    9007199254740993,
                    "note",
                    "text",
                    serde_json::json!("changed"),
                )],
                &[delete(999)],
                &[],
            )
            .await
            .expect_err("stale key must fail");
        assert!(error.to_string().contains("expected exactly 1"));
        let note: String = sqlx::query_scalar(&format!(
            "SELECT note FROM public.{quoted} WHERE id = 9007199254740993"
        ))
        .fetch_one(&driver.pool)
        .await
        .expect("read rollback");
        assert_eq!(note, "original");

        driver
            .explain(
                &format!(
                    "UPDATE public.{quoted} SET note = 'explained' WHERE id = 9007199254740993"
                ),
                true,
            )
            .await
            .expect("explain analyzed update");
        let note: String = sqlx::query_scalar(&format!(
            "SELECT note FROM public.{quoted} WHERE id = 9007199254740993"
        ))
        .fetch_one(&driver.pool)
        .await
        .expect("read explain rollback");
        assert_eq!(note, "original");

        let affected = driver
            .apply_edits(
                &[
                    edit(
                        9007199254740993,
                        "note",
                        "text",
                        serde_json::json!("customer's"),
                    ),
                    edit(2, "payload", "json", serde_json::json!("paid")),
                ],
                &[],
                &[],
            )
            .await
            .expect("commit valid edits");
        assert_eq!(affected, 2);
        let payload: String = sqlx::query_scalar(&format!(
            "SELECT payload::text FROM public.{quoted} WHERE id = 2"
        ))
        .fetch_one(&driver.pool)
        .await
        .expect("read json");
        assert_eq!(payload, "\"paid\"");

        // The missing delete key must roll back the valid first deletion.
        sqlx::query(&format!(
            "INSERT INTO public.{quoted} VALUES (3, 'third', 'null'::json)"
        ))
        .execute(&driver.pool)
        .await
        .expect("seed third row");
        let error = driver
            .apply_edits(&[], &[delete(3), delete(999)], &[])
            .await
            .expect_err("stale delete key must fail");
        assert!(error.to_string().contains("expected exactly 1"));
        let count: i64 = sqlx::query_scalar(&format!(
            "SELECT COUNT(*) FROM public.{quoted} WHERE id = 3"
        ))
        .fetch_one(&driver.pool)
        .await
        .expect("read rollback");
        assert_eq!(
            count, 1,
            "missing delete key must roll back earlier deletes"
        );

        // A valid deletion must remove exactly one row.
        let affected = driver
            .apply_edits(&[], &[delete(2), delete(3)], &[])
            .await
            .expect("commit valid deletions");
        assert_eq!(affected, 2);
        let count: i64 = sqlx::query_scalar(&format!(
            "SELECT COUNT(*) FROM public.{quoted} WHERE id IN (2, 3)"
        ))
        .fetch_one(&driver.pool)
        .await
        .expect("count deleted rows");
        assert_eq!(count, 0);

        let affected = driver
            .apply_edits(
                &[],
                &[],
                &[RowInsert {
                    schema: "public".into(),
                    table: table.clone(),
                    values: vec![crate::db::InsertValue {
                        column: "id".into(),
                        data_type: "int8".into(),
                        value: serde_json::json!(4),
                    }],
                }],
            )
            .await
            .expect("insert with database defaults");
        assert_eq!(affected, 1);
        let note: String =
            sqlx::query_scalar(&format!("SELECT note FROM public.{quoted} WHERE id = 4"))
                .fetch_one(&driver.pool)
                .await
                .expect("read inserted default");
        assert_eq!(note, "default note");

        let result = driver
            .run_query(
                &format!("SELECT id FROM public.{quoted} ORDER BY id DESC"),
                250,
            )
            .await
            .expect("read int8");
        assert_eq!(result.rows[0][0], serde_json::json!("9007199254740993"));

        sqlx::query(&format!("DROP TABLE public.{quoted}"))
            .execute(&driver.pool)
            .await
            .expect("drop test table");
    }

    #[tokio::test]
    async fn query_options_enforce_read_only_and_statement_timeout() {
        let driver = PostgresDriver::connect(&test_config())
            .await
            .expect("connect");
        let table = format!("quak_cli_test_{}", std::process::id());
        let quoted = quote_ident(&table);
        sqlx::query(&format!("DROP TABLE IF EXISTS public.{quoted}"))
            .execute(&driver.pool)
            .await
            .expect("clean old test table");
        sqlx::query(&format!(
            "CREATE TABLE public.{quoted} (id BIGINT PRIMARY KEY, value TEXT)"
        ))
        .execute(&driver.pool)
        .await
        .expect("create test table");
        sqlx::query(&format!(
            "INSERT INTO public.{quoted} VALUES (1, 'original')"
        ))
        .execute(&driver.pool)
        .await
        .expect("seed test table");

        let read_only = QueryOptions {
            read_only: true,
            statement_timeout_ms: 0,
            lock_timeout_ms: 0,
        };
        let error = driver
            .run_query_with_options(
                &format!("UPDATE public.{quoted} SET value = 'changed' WHERE id = 1"),
                100,
                read_only,
            )
            .await
            .expect_err("write must be rejected");
        assert!(error.to_string().contains("read-only transaction"));
        let result = driver
            .run_query_with_options(
                &format!("SELECT value FROM public.{quoted} WHERE id = 1"),
                100,
                read_only,
            )
            .await
            .expect("read back original value");
        assert_eq!(result.rows[0][0], serde_json::json!("original"));

        let timed_out = driver
            .run_query_with_options(
                "SELECT pg_sleep(0.2)",
                100,
                QueryOptions {
                    read_only: true,
                    statement_timeout_ms: 50,
                    lock_timeout_ms: 0,
                },
            )
            .await
            .expect_err("statement timeout must cancel the query");
        assert!(timed_out.to_string().contains("statement timeout"));

        sqlx::query(&format!("DROP TABLE public.{quoted}"))
            .execute(&driver.pool)
            .await
            .expect("drop test table");
    }

    #[tokio::test]
    async fn smoke_connect_and_list_tables() {
        for mode in [crate::db::SslMode::Disable, crate::db::SslMode::Prefer] {
            let mut cfg = test_config();
            cfg.ssl_mode = mode;
            let driver = PostgresDriver::connect(&cfg).await.expect("connect");
            let mixed_table = quote_ident("quakMixedCase");
            sqlx::query(&format!("DROP TABLE IF EXISTS public.{mixed_table}"))
                .execute(&driver.pool)
                .await
                .expect("drop old mixed-case table");
            sqlx::query(&format!(
                "CREATE TABLE public.{mixed_table} ({} bigint PRIMARY KEY, {} text NOT NULL)",
                quote_ident("userId"),
                quote_ident("displayName")
            ))
            .execute(&driver.pool)
            .await
            .expect("create mixed-case table");
            sqlx::query(&format!(
                "INSERT INTO public.{mixed_table} ({}, {}) VALUES (1, 'Ada')",
                quote_ident("userId"),
                quote_ident("displayName")
            ))
            .execute(&driver.pool)
            .await
            .expect("insert mixed-case row");
            let mixed_columns = driver
                .list_columns("public", "quakMixedCase")
                .await
                .expect("list mixed-case columns");
            assert!(
                mixed_columns
                    .iter()
                    .any(|column| column.name == "userId" && column.is_pk)
            );
            assert!(
                mixed_columns
                    .iter()
                    .any(|column| column.name == "displayName")
            );
            let mixed_result = driver
                .run_query(
                    &format!(
                        "SELECT {}, {} FROM public.{mixed_table}",
                        quote_ident("userId"),
                        quote_ident("displayName")
                    ),
                    250,
                )
                .await
                .expect("query mixed-case identifiers");
            assert_eq!(mixed_result.columns[0].name, "userId");
            assert_eq!(mixed_result.columns[1].name, "displayName");
            assert_eq!(mixed_result.rows[0][1], serde_json::json!("Ada"));
            sqlx::query(&format!("DROP TABLE public.{mixed_table}"))
                .execute(&driver.pool)
                .await
                .expect("drop mixed-case table");

            let tables = driver.list_tables("public").await.expect("list_tables");
            let users = tables
                .iter()
                .find(|table| table.name == "users")
                .unwrap_or_else(|| panic!("users table missing: {tables:?}"));
            assert!(users.column_count > 0, "users column count missing");
            let columns = driver
                .list_columns("public", "users")
                .await
                .expect("list user columns");
            assert!(
                columns
                    .iter()
                    .any(|column| column.name == "id" && column.is_pk)
            );
            let indexes = driver
                .list_indexes("public", "users")
                .await
                .expect("list user indexes");
            assert!(indexes.iter().any(|index| index.name == "users_pkey"));
            let constraints = driver
                .list_constraints("public", "users")
                .await
                .expect("list user constraints");
            assert!(
                constraints
                    .iter()
                    .any(|constraint| constraint.name == "users_pkey")
            );
            let ddl = driver.get_ddl("public", "users").await.expect("user ddl");
            assert!(ddl.contains("CREATE TABLE"));
            let plan = driver
                .explain("SELECT * FROM public.users", true)
                .await
                .expect("explain analyze users");
            let entry = plan
                .as_array()
                .and_then(|items| items.first())
                .expect("plan entry");
            assert!(entry["Plan"]["Node Type"].is_string());
            assert!(entry["Execution Time"].is_number());
        }
    }
}
