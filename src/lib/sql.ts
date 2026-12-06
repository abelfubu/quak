/** Database bridge types and SQL/grid helpers. */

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
}

/** Matches ColumnInfo in src-tauri/src/db/mod.rs. */
export interface ColumnInfo extends QueryColumn {
  nullable: boolean;
  default: string | null;
  isPk: boolean;
  isFk: boolean;
}

/** Matches QueryResult in src-tauri/src/db/mod.rs. */
export interface QueryResult {
  columns: QueryColumn[];
  rows: CellValue[][];
  rowCount: number;
  durationMs: number;
  truncated: boolean;
}

/** Quote a PostgreSQL identifier, including embedded double quotes. */
export function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

/** Build a bounded-read table query. The filter is intentional raw SQL. */
export function buildTableQuery(schema: string, table: string, filter: string): string {
  const relation = `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`;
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
