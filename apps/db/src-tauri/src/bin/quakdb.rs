//! One-shot agent and shell interface over the shared quak-db service.

use clap::{Args, Parser, Subcommand, ValueEnum};
use quak_db_lib::config::load_connection_config;
use quak_db_lib::db::{
    ColumnInfo, ConnectionConfig, DbError, QueryOptions, QueryRequest, QueryResult, QueryService,
    TableInfo, create_driver,
};
use quak_db_lib::integration::{IntegrationManager, IntegrationStatus, SKILL};
use serde_json::Value;
use std::io::{IsTerminal, Read, Write};
use std::path::PathBuf;
use std::process::ExitCode;
use std::time::Duration;

#[derive(Parser)]
#[command(
    name = "quakdb",
    version,
    about = "Query quak-db connections from agents and shells"
)]
#[command(
    after_help = "Examples:\n  quakdb -c local -q 'SELECT * FROM \"orderItems\" LIMIT 20'\n  quakdb query -c local --file report.sql --format json\n  printf 'SELECT 1' | quakdb query -c local\n  quakdb tables -c local\n  quakdb schema -c local --table orderItems"
)]
struct Cli {
    #[command(subcommand)]
    command: Option<Command>,
    /// Connection ID from the shared quak/db.yml store.
    #[arg(short = 'c', global = true)]
    connection: Option<String>,
    /// SQL to execute. Without this or --file, SQL is read from stdin.
    #[arg(short = 'q', global = true, conflicts_with = "file")]
    query: Option<String>,
    /// Read SQL from a UTF-8 file.
    #[arg(long, global = true, conflicts_with = "query")]
    file: Option<PathBuf>,
    /// Output format. Defaults to JSON for pipes and table in a terminal.
    #[arg(long, global = true, value_enum)]
    format: Option<OutputFormat>,
    /// Maximum number of returned rows.
    #[arg(long, global = true, default_value_t = 1000)]
    limit: u32,
    /// Statement timeout in milliseconds; zero disables it.
    #[arg(long, global = true, default_value_t = 10_000)]
    timeout: u64,
    /// Lock timeout in milliseconds; zero disables it.
    #[arg(long, global = true, default_value_t = 0)]
    lock_timeout: u64,
    /// Permit writes. Without this, PostgreSQL runs in a read-only transaction.
    #[arg(long, global = true)]
    allow_write: bool,
}

#[derive(Subcommand)]
enum Command {
    /// Execute SQL. This is also the default when -q or --file is present.
    Query,
    /// Inspect configured connections without exposing credentials.
    Connections(ConnectionsCommand),
    /// List tables in a schema.
    Tables(TablesArgs),
    /// List columns for one table.
    Schema(SchemaArgs),
    /// Install or remove the bundled agent skill in supported harnesses.
    Integration(IntegrationArgs),
    /// Print the bundled agent skill without installing it.
    Skill,
}

#[derive(Args)]
struct ConnectionsCommand {
    #[command(subcommand)]
    command: ConnectionsAction,
}

#[derive(Subcommand)]
enum ConnectionsAction {
    /// List connection IDs, engines, and endpoints. Passwords are never printed.
    List,
}

#[derive(Args)]
struct TablesArgs {
    #[arg(long, default_value = "public")]
    schema: String,
}

#[derive(Args)]
struct SchemaArgs {
    #[arg(long)]
    table: String,
    #[arg(long, default_value = "public")]
    schema: String,
}

#[derive(Args)]
struct IntegrationArgs {
    /// Show harness detection and installation status without changing files.
    #[arg(long, conflicts_with = "remove")]
    list: bool,
    /// Harness to manage. Repeat for multiple harnesses.
    #[arg(long = "harness", value_parser = ["pi", "claude", "codex"], conflicts_with = "all")]
    harnesses: Vec<String>,
    /// Manage all known harnesses.
    #[arg(long)]
    all: bool,
    /// Also manage this harness-compatible skills directory.
    #[arg(long)]
    skills_dir: Option<PathBuf>,
    /// Remove managed symlinks instead of installing them.
    #[arg(long)]
    remove: bool,
    /// Show the operation without writing files.
    #[arg(long)]
    dry_run: bool,
}

#[derive(Clone, Copy, ValueEnum)]
enum OutputFormat {
    Json,
    Jsonl,
    Csv,
    Table,
}

struct CliError {
    code: u8,
    message: String,
}

impl CliError {
    fn usage(message: impl Into<String>) -> Self {
        Self {
            code: 2,
            message: message.into(),
        }
    }

    fn config(error: impl std::fmt::Display) -> Self {
        Self {
            code: 3,
            message: error.to_string(),
        }
    }

    fn database(error: DbError) -> Self {
        let message = error.to_string();
        let code = match &error {
            DbError::Config(_) => 3,
            DbError::Connect(_) | DbError::NotConnected(_) | DbError::Unsupported(_) => 4,
            DbError::Query(message)
                if message.to_lowercase().contains("timeout")
                    || message.to_lowercase().contains("timed out") =>
            {
                6
            }
            DbError::Query(_) => 5,
        };
        Self { code, message }
    }
}

#[tokio::main]
async fn main() -> ExitCode {
    match run(Cli::parse()).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("quakdb: {}", error.message);
            ExitCode::from(error.code)
        }
    }
}

async fn run(cli: Cli) -> Result<(), CliError> {
    let format = cli.format.unwrap_or_else(|| {
        if std::io::stdout().is_terminal() {
            OutputFormat::Table
        } else {
            OutputFormat::Json
        }
    });
    match cli.command {
        Some(Command::Connections(command)) => match command.command {
            ConnectionsAction::List => print_connections(load_connections()?, format)?,
        },
        Some(Command::Tables(args)) => {
            let config = connection(&cli.connection)?;
            let driver = create_driver(config).await.map_err(CliError::database)?;
            let tables = driver
                .list_tables(&args.schema)
                .await
                .map_err(CliError::database)?;
            print_tables(tables, format)?;
        }
        Some(Command::Integration(args)) => run_integration(args, format)?,
        Some(Command::Skill) => print!("{SKILL}"),
        Some(Command::Schema(args)) => {
            let config = connection(&cli.connection)?;
            let driver = create_driver(config).await.map_err(CliError::database)?;
            let columns = driver
                .list_columns(&args.schema, &args.table)
                .await
                .map_err(CliError::database)?;
            print_columns(columns, format)?;
        }
        Some(Command::Query) | None => {
            let sql = query_sql(&cli)?;
            let config = connection(&cli.connection)?;
            let options = QueryOptions {
                read_only: !cli.allow_write,
                statement_timeout_ms: cli.timeout,
                lock_timeout_ms: cli.lock_timeout,
            };
            let request = QueryRequest {
                connection_id: config.id.clone(),
                sql,
                limit: cli.limit,
                options,
            };
            let execution = QueryService.execute(request);
            let result = if cli.timeout > 0 {
                tokio::time::timeout(Duration::from_millis(cli.timeout + 1000), execution)
                    .await
                    .map_err(|_| CliError {
                        code: 6,
                        message: format!("query timed out after {} ms", cli.timeout),
                    })?
                    .map_err(CliError::database)?
            } else {
                execution.await.map_err(CliError::database)?
            };
            print_result(result, format)?;
        }
    }
    Ok(())
}

fn run_integration(args: IntegrationArgs, format: OutputFormat) -> Result<(), CliError> {
    let mut manager = IntegrationManager::from_environment().map_err(CliError::usage)?;
    if let Some(path) = &args.skills_dir {
        manager.add_custom(path);
    }
    let mut ids = args.harnesses.clone();
    if args.all {
        ids.extend(["pi".into(), "claude".into(), "codex".into()]);
    }
    if args.skills_dir.is_some() {
        ids.push("custom".into());
    }

    if args.list {
        let statuses = if ids.is_empty() {
            manager.statuses()
        } else {
            manager.status_for(&ids).map_err(CliError::usage)?
        };
        return print_integrations(&statuses, format, "Harness");
    }
    if ids.is_empty() {
        if !std::io::stdin().is_terminal() {
            return Err(CliError::usage(
                "noninteractive integration requires --harness, --all, or --skills-dir",
            ));
        }
        ids = prompt_harnesses(&manager)?;
    }
    if ids.is_empty() {
        eprintln!("Integration unchanged.");
        return Ok(());
    }

    let statuses = if args.remove {
        manager
            .remove(&ids, args.dry_run)
            .map_err(CliError::usage)?
    } else {
        manager
            .install(&ids, args.dry_run)
            .map_err(CliError::usage)?
    };
    let action = if args.dry_run {
        if args.remove {
            "Would remove"
        } else {
            "Would install"
        }
    } else if args.remove {
        "Removed"
    } else {
        "Installed"
    };
    print_integrations(&statuses, format, action)
}

fn prompt_harnesses(manager: &IntegrationManager) -> Result<Vec<String>, CliError> {
    let statuses = manager.statuses();
    eprintln!("quakdb agent skill integration:");
    for (index, status) in statuses.iter().enumerate() {
        eprintln!(
            "  {}. {} [{}] {}{}",
            index + 1,
            status.name,
            if status.installed {
                "installed"
            } else {
                "not installed"
            },
            status.path.display(),
            if status.detected {
                ""
            } else {
                " (not detected)"
            },
        );
    }
    eprint!("Select numbers separated by commas, 'all', or 'q' to cancel: ");
    std::io::stderr().flush().map_err(CliError::io)?;
    let mut input = String::new();
    std::io::stdin()
        .read_line(&mut input)
        .map_err(CliError::io)?;
    let input = input.trim();
    if input.is_empty() || input.eq_ignore_ascii_case("q") {
        return Ok(Vec::new());
    }
    if input.eq_ignore_ascii_case("all") {
        return Ok(statuses.into_iter().map(|status| status.id).collect());
    }
    let mut ids = Vec::new();
    for token in input.split(|character: char| character == ',' || character.is_whitespace()) {
        if token.is_empty() {
            continue;
        }
        let index = token
            .parse::<usize>()
            .ok()
            .and_then(|index| index.checked_sub(1))
            .and_then(|index| statuses.get(index))
            .ok_or_else(|| CliError::usage(format!("invalid harness selection: {token}")))?;
        ids.push(index.id.clone());
    }
    Ok(ids)
}

fn print_integrations(
    statuses: &[IntegrationStatus],
    format: OutputFormat,
    action: &str,
) -> Result<(), CliError> {
    match format {
        OutputFormat::Json => print_json(statuses),
        OutputFormat::Jsonl => {
            for status in statuses {
                println!("{}", serde_json::to_string(status).map_err(CliError::io)?);
            }
            Ok(())
        }
        OutputFormat::Csv | OutputFormat::Table => {
            let rows: Vec<Vec<String>> = statuses
                .iter()
                .map(|status| {
                    vec![
                        action.into(),
                        status.name.clone(),
                        if status.blocked {
                            "blocked".into()
                        } else if status.installed {
                            "installed".into()
                        } else {
                            "not installed".into()
                        },
                        status.path.display().to_string(),
                    ]
                })
                .collect();
            print_table(&["ACTION", "HARNESS", "STATUS", "PATH"], &rows)
        }
    }
}

fn load_connections() -> Result<Vec<ConnectionConfig>, CliError> {
    load_connection_config()
        .map(|loaded| loaded.connections)
        .map_err(CliError::config)
}

fn connection(id: &Option<String>) -> Result<ConnectionConfig, CliError> {
    let id = id
        .clone()
        .or_else(|| std::env::var("QUAKDB_CONNECTION").ok());
    let id = id
        .as_deref()
        .ok_or_else(|| CliError::usage("missing connection ID; use -c or QUAKDB_CONNECTION"))?;
    load_connections()?
        .into_iter()
        .find(|connection| connection.id == id)
        .ok_or_else(|| CliError {
            code: 4,
            message: format!("unknown connection ID: {id}"),
        })
}

fn query_sql(cli: &Cli) -> Result<String, CliError> {
    let sql = if let Some(sql) = &cli.query {
        sql.clone()
    } else if let Some(path) = &cli.file {
        std::fs::read_to_string(path)
            .map_err(|error| CliError::usage(format!("cannot read {}: {error}", path.display())))?
    } else if !std::io::stdin().is_terminal() {
        let mut sql = String::new();
        std::io::stdin()
            .read_to_string(&mut sql)
            .map_err(|error| CliError::usage(error.to_string()))?;
        sql
    } else {
        return Err(CliError::usage("missing SQL; use -q, --file, or stdin"));
    };
    if sql.trim().is_empty() {
        return Err(CliError::usage("SQL is empty"));
    }
    Ok(sql)
}

fn print_result(result: QueryResult, format: OutputFormat) -> Result<(), CliError> {
    match format {
        OutputFormat::Json => print_json(&result),
        OutputFormat::Jsonl => {
            let names: Vec<&str> = result
                .columns
                .iter()
                .map(|column| column.name.as_str())
                .collect();
            let stdout = std::io::stdout();
            let mut output = stdout.lock();
            for row in result.rows {
                // Keep values positional: joins can contain duplicate names.
                writeln!(
                    output,
                    "{}",
                    serde_json::json!({ "columns": names, "values": row })
                )
                .map_err(CliError::io)?;
            }
            Ok(())
        }
        OutputFormat::Csv => {
            let stdout = std::io::stdout();
            let mut output = stdout.lock();
            writeln!(
                output,
                "{}",
                result
                    .columns
                    .iter()
                    .map(|column| csv(&column.name))
                    .collect::<Vec<_>>()
                    .join(",")
            )
            .map_err(CliError::io)?;
            for row in result.rows {
                writeln!(
                    output,
                    "{}",
                    row.iter()
                        .map(|value| csv(&display(value)))
                        .collect::<Vec<_>>()
                        .join(",")
                )
                .map_err(CliError::io)?;
            }
            Ok(())
        }
        OutputFormat::Table => {
            let header: Vec<String> = result
                .columns
                .iter()
                .map(|column| column.name.clone())
                .collect();
            let rows: Vec<Vec<String>> = result
                .rows
                .iter()
                .map(|row| row.iter().map(display).collect())
                .collect();
            print_table_strings(&header, &rows)?;
            eprintln!(
                "{} row{}{}",
                result.row_count,
                if result.row_count == 1 { "" } else { "s" },
                if result.truncated { " (truncated)" } else { "" }
            );
            Ok(())
        }
    }
}

fn print_connections(
    connections: Vec<ConnectionConfig>,
    format: OutputFormat,
) -> Result<(), CliError> {
    if matches!(format, OutputFormat::Json | OutputFormat::Jsonl) {
        let safe: Vec<Value> = connections
            .into_iter()
            .map(|connection| {
                serde_json::json!({
                    "id": connection.id,
                    "name": connection.name,
                    "engine": connection.engine,
                    "host": connection.host,
                    "port": connection.port,
                    "database": connection.database,
                    "username": connection.username,
                    "sslMode": connection.ssl_mode,
                    "readOnly": connection.read_only,
                })
            })
            .collect();
        if matches!(format, OutputFormat::Jsonl) {
            for connection in safe {
                println!("{connection}");
            }
            return Ok(());
        }
        return print_json(&safe);
    }
    let rows: Vec<Vec<String>> = connections
        .into_iter()
        .map(|connection| {
            vec![
                connection.id,
                connection.name,
                connection.engine.as_str().into(),
                connection.host,
                connection.database,
            ]
        })
        .collect();
    print_table(&["ID", "NAME", "ENGINE", "HOST", "DATABASE"], &rows)
}

fn print_tables(tables: Vec<TableInfo>, format: OutputFormat) -> Result<(), CliError> {
    if matches!(format, OutputFormat::Json | OutputFormat::Jsonl) {
        if matches!(format, OutputFormat::Jsonl) {
            for table in tables {
                println!("{}", serde_json::to_string(&table).map_err(CliError::io)?);
            }
            return Ok(());
        }
        return print_json(&tables);
    }
    let rows: Vec<Vec<String>> = tables
        .into_iter()
        .map(|table| {
            vec![
                table.name,
                format!("{:?}", table.kind),
                table.column_count.to_string(),
                table.row_estimate.to_string(),
            ]
        })
        .collect();
    print_table(&["TABLE", "KIND", "COLUMNS", "ESTIMATED ROWS"], &rows)
}

fn print_columns(columns: Vec<ColumnInfo>, format: OutputFormat) -> Result<(), CliError> {
    if matches!(format, OutputFormat::Json | OutputFormat::Jsonl) {
        if matches!(format, OutputFormat::Jsonl) {
            for column in columns {
                println!("{}", serde_json::to_string(&column).map_err(CliError::io)?);
            }
            return Ok(());
        }
        return print_json(&columns);
    }
    let rows: Vec<Vec<String>> = columns
        .into_iter()
        .map(|column| {
            vec![
                column.name,
                column.data_type,
                column.nullable.to_string(),
                column.default.unwrap_or_default(),
                column.is_pk.to_string(),
                column.is_fk.to_string(),
            ]
        })
        .collect();
    print_table(
        &["COLUMN", "TYPE", "NULLABLE", "DEFAULT", "PK", "FK"],
        &rows,
    )
}

fn print_json<T: serde::Serialize + ?Sized>(value: &T) -> Result<(), CliError> {
    let stdout = std::io::stdout();
    serde_json::to_writer_pretty(stdout.lock(), value).map_err(CliError::io)?;
    println!();
    Ok(())
}

fn print_table(header: &[&str], rows: &[Vec<String>]) -> Result<(), CliError> {
    print_table_strings(
        &header
            .iter()
            .map(|value| (*value).to_owned())
            .collect::<Vec<_>>(),
        rows,
    )
}

fn print_table_strings(header: &[String], rows: &[Vec<String>]) -> Result<(), CliError> {
    let widths: Vec<usize> = header
        .iter()
        .enumerate()
        .map(|(index, name)| {
            rows.iter().fold(name.len(), |width, row| {
                width.max(row.get(index).map_or(0, String::len))
            })
        })
        .collect();
    let line = |row: &[String]| {
        row.iter()
            .enumerate()
            .map(|(index, value)| format!("{value:<width$}", width = widths[index]))
            .collect::<Vec<_>>()
            .join("  ")
    };
    println!("{}", line(header));
    println!(
        "{}",
        widths
            .iter()
            .map(|width| "-".repeat(*width))
            .collect::<Vec<_>>()
            .join("  ")
    );
    for row in rows {
        println!("{}", line(row));
    }
    Ok(())
}

fn display(value: &Value) -> String {
    match value {
        Value::Null => "NULL".into(),
        Value::String(value) => value.clone(),
        _ => value.to_string(),
    }
}

fn csv(value: &str) -> String {
    if value.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_owned()
    }
}

impl CliError {
    fn io(error: impl std::fmt::Display) -> Self {
        Self {
            code: 2,
            message: error.to_string(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_escapes_fields_and_values_remain_typed() {
        assert_eq!(csv("a,b"), "\"a,b\"");
        assert_eq!(csv("say \"hello\""), "\"say \"\"hello\"\"\"");
        assert_eq!(display(&Value::Null), "NULL");
        assert_eq!(display(&serde_json::json!(42)), "42");
    }

    #[test]
    fn cli_accepts_root_shorthand_and_agent_defaults() {
        let cli = Cli::try_parse_from(["quakdb", "-c", "local", "-q", "SELECT 1"]).unwrap();
        assert_eq!(cli.connection.as_deref(), Some("local"));
        assert_eq!(cli.query.as_deref(), Some("SELECT 1"));
        assert_eq!(cli.limit, 1000);
        assert!(!cli.allow_write);
    }
}
