import { invoke } from "@tauri-apps/api/core";
import { getDialect, type SqlDialect } from "./dialect";
import type { ColumnInfo } from "./sql";
import type { TableInfo } from "../stores/connections";

export type SqlCompletionKind = "Keyword" | "Table" | "View" | "Column";

export interface SqlCompletionItem {
  label: string;
  kind: SqlCompletionKind;
  detail?: string;
  insertText?: string;
  filterText?: string;
}

export const SQL_KEYWORDS = [
  "SELECT", "FROM", "WHERE", "JOIN", "LEFT JOIN", "INNER JOIN", "GROUP BY",
  "ORDER BY", "HAVING", "LIMIT", "OFFSET", "INSERT INTO", "VALUES", "UPDATE",
  "SET", "DELETE FROM", "RETURNING", "WITH", "AS", "DISTINCT", "UNION ALL",
  "CREATE TABLE", "ALTER TABLE", "DROP TABLE", "EXPLAIN", "ANALYZE",
].map((label) => ({ label, kind: "Keyword" as const }));

interface SqlToken {
  value: string;
  quoted: boolean;
  identifier: boolean;
}

const COLUMN_CACHE = new Map<string, Promise<ColumnInfo[]>>();

/** Shared schema-column cache for query and filter editors. */
export function loadColumns(connId: string, table: string, schema = "public") {
  const key = `${connId}:${schema}.${table}`;
  let request = COLUMN_CACHE.get(key);
  if (!request) {
    request = invoke<ColumnInfo[]>("list_columns", { id: connId, schema, table });
    COLUMN_CACHE.set(key, request);
    request.catch(() => COLUMN_CACHE.delete(key));
  }
  return request;
}

export async function columnCompletionItems(
  connId: string,
  schema: string,
  tables: string[],
  dialect: SqlDialect,
  cached?: (table: string) => ColumnInfo[] | undefined,
): Promise<SqlCompletionItem[]> {
  const columns = await Promise.all(tables.map((table) => {
    const existing = cached?.(table);
    return existing ? Promise.resolve(existing) : loadColumns(connId, table, schema).catch(() => []);
  }));
  return columns.flatMap((list, index) => list.map((column) => ({
    label: column.name,
    kind: "Column",
    detail: column.dataType,
    insertText: dialect.quoteIdentifier(column.name),
    filterText: `${tables[index]} ${column.name}`,
  })));
}

const isWord = (char: string) => /[A-Za-z0-9_$\u0080-\uFFFF]/.test(char);

/** Scan enough SQL structure to find relations without reading strings/comments as SQL. */
function scanSql(sql: string, dialect: SqlDialect): SqlToken[] {
  const tokens: SqlToken[] = [];
  let index = 0;
  while (index < sql.length) {
    const char = sql[index];
    if (/\s/.test(char)) { index++; continue; }
    if (char === "-" && sql[index + 1] === "-") {
      const end = sql.indexOf("\n", index + 2);
      index = end === -1 ? sql.length : end + 1;
      continue;
    }
    if (char === "/" && sql[index + 1] === "*") {
      let depth = 1;
      index += 2;
      while (index < sql.length && depth > 0) {
        if (sql[index] === "/" && sql[index + 1] === "*") { depth++; index += 2; }
        else if (sql[index] === "*" && sql[index + 1] === "/") { depth--; index += 2; }
        else index++;
      }
      continue;
    }
    if (char === "'") {
      index++;
      while (index < sql.length) {
        if (sql[index] === "'" && sql[index + 1] === "'") index += 2;
        else if (sql[index++] === "'") break;
      }
      continue;
    }
    if (char === dialect.identifierQuote) {
      const quote = dialect.identifierQuote;
      let value = "";
      index++;
      while (index < sql.length) {
        if (sql[index] === quote && sql[index + 1] === quote) { value += quote; index += 2; }
        else if (sql[index] === quote) { index++; break; }
        else value += sql[index++];
      }
      tokens.push({ value, quoted: true, identifier: true });
      continue;
    }
    if (char === "$" && dialect.supportsDollarQuotedStrings) {
      const delimiter = /^\$[A-Za-z_]*\$/.exec(sql.slice(index))?.[0];
      if (delimiter) {
        const end = sql.indexOf(delimiter, index + delimiter.length);
        index = end === -1 ? sql.length : end + delimiter.length;
        continue;
      }
    }
    if (isWord(char)) {
      const start = index++;
      while (index < sql.length && isWord(sql[index])) index++;
      const value = sql.slice(start, index);
      tokens.push({ value: dialect.unquotedIdentifierCase === "lower" ? value.toLowerCase() : value, quoted: false, identifier: true });
      continue;
    }
    tokens.push({ value: char, quoted: false, identifier: false });
    index++;
  }
  return tokens;
}

/** Exact, deduplicated relation names referenced by FROM/JOIN/UPDATE/INTO. */
export function referencedTables(sql: string, dialect: SqlDialect = getDialect()): string[] {
  const tokens = scanSql(sql, dialect);
  const tables = new Set<string>();
  const relationKeywords = new Set(["from", "join", "update", "into"]);
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.quoted || !relationKeywords.has(token.value.toLowerCase())) continue;
    index++;
    if (tokens[index]?.value.toLowerCase() === "only" && !tokens[index].quoted) index++;
    if (!tokens[index]?.identifier) continue;
    let table = tokens[index].value;
    while (tokens[index + 1]?.value === "." && tokens[index + 2]?.identifier) {
      table = tokens[index + 2].value;
      index += 2;
    }
    tables.add(table);
  }
  return [...tables];
}

export interface ColumnMetadata { isPk: boolean; isFk: boolean }
export interface ConnectionSnapshot {
  schemas: string[];
  tables: TableInfo[];
  tableColumns: Record<string, string[]>;
  columnMetadata: Record<string, Record<string, ColumnMetadata>>;
}

/** Rebuild completion metadata from persisted, non-secret catalog state. */
export function schemaFromSnapshot(
  connection: ConnectionSnapshot,
  metadata: Record<string, Record<string, ColumnMetadata>> = {},
): { schemas: string[]; tables: SchemaCompletions["tables"]; tableColumns: Record<string, string[]> } {
  const schemas = [...new Set([...connection.schemas, ...connection.tables.map((table) => table.schema)])].sort();
  const tables: SchemaCompletions["tables"] = {};
  const tableColumns: Record<string, string[]> = {};
  for (const table of connection.tables) {
    const key = `${table.schema}.${table.name}`;
    const columns = connection.tableColumns[key] ?? [];
    tables[key] = columns.map((column) => ({
      name: column,
      isPk: metadata[key]?.[column]?.isPk ?? false,
      isFk: metadata[key]?.[column]?.isFk ?? false,
    }));
    tableColumns[key] = columns;
  }
  return { schemas, tables, tableColumns };
}

/** Internal shape shared with SqlEditor without importing UI code into persistence. */
export interface SchemaCompletions {
  schemas: string[];
  tables: Record<string, Array<{ name: string; isPk: boolean; isFk: boolean }>>;
  tableColumns: Record<string, string[]>;
}
