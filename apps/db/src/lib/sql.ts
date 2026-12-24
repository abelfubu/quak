/** Database bridge types and SQL/grid helpers. */

import { getDialect, type SqlDialect } from "./dialect";

export type CellValue =
  | null
  | boolean
  | number
  | string
  | CellValue[]
  | { [key: string]: CellValue };

/** Matches ColumnMeta in src-tauri/src/db/mod.rs. */
export interface QueryColumn {
  name: string;
  dataType: string;
  isPk?: boolean;
  isGenerated?: boolean;
}

/** Matches ColumnInfo in src-tauri/src/db/mod.rs. */
export interface ColumnInfo extends QueryColumn {
  nullable: boolean;
  default: string | null;
  isPk: boolean;
  isFk: boolean;
  isGenerated?: boolean;
}

/** Matches QueryResult in src-tauri/src/db/mod.rs. */
export interface QueryResult {
  columns: QueryColumn[];
  rows: CellValue[][];
  rowCount: number;
  durationMs: number;
  truncated: boolean;
}

/** Quote an identifier with the active dialect (PostgreSQL by default). */
export function quoteIdentifier(identifier: string, dialect: SqlDialect = getDialect()): string {
  return dialect.quoteIdentifier(identifier);
}

/** Build a bounded-read table query. The filter is intentional raw SQL. */
export function buildTableQuery(schema: string, table: string, filter: string, dialect: SqlDialect = getDialect()): string {
  const relation = `${dialect.quoteIdentifier(schema)}.${dialect.quoteIdentifier(table)}`;
  const clause = filter.trim();
  return `SELECT * FROM ${relation}${clause ? ` WHERE ${clause}` : ""}`;
}

export function rowToObject(columns: QueryColumn[], row: CellValue[]): Record<string, CellValue> {
  return Object.fromEntries(columns.map((column, index) => [column.name, row[index] ?? null]));
}

/** Display a cell without losing null/object distinction. */
export function formatCell(value: CellValue | undefined): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function rowToTsv(row: CellValue[]): string {
  return row.map((value) => formatCell(value)).join("\t");
}
