import {
  formatCell,
  quoteIdentifier,
  type CellValue,
  type ColumnInfo,
  type QueryColumn,
} from "./sql";

export interface PendingEdit {
  id: string;
  connId: string;
  schema: string;
  table: string;
  pkColumn: string;
  pkValue: CellValue;
  column: string;
  dataType: string;
  original: CellValue;
  value: CellValue;
}

export interface PendingInsertValue {
  column: string;
  dataType: string;
  value: CellValue;
}

export interface PendingInsert {
  id: string;
  connId: string;
  schema: string;
  table: string;
  values: PendingInsertValue[];
}

export interface PendingDelete {
  id: string;
  connId: string;
  schema: string;
  table: string;
  pkColumn: string;
  pkValue: CellValue;
}

export function sameCell(a: CellValue | undefined, b: CellValue | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function pendingEditId(edit: Omit<PendingEdit, "id">): string {
  return JSON.stringify([
    edit.connId,
    edit.schema,
    edit.table,
    edit.pkColumn,
    edit.pkValue,
    edit.column,
  ]);
}

export function pendingDeleteId(input: Omit<PendingDelete, "id">): string {
  return JSON.stringify(["delete", input.connId, input.schema, input.table, input.pkColumn, input.pkValue]);
}

/** Values sent by INSERT; omitted columns let the database apply defaults. */
export function initialInsertValues(columns: ColumnInfo[], source?: CellValue[]): PendingInsertValue[] {
  return columns.flatMap((column, index) => {
    if (column.isGenerated || column.default !== null || (source && column.isPk)) return [];
    return [{ column: column.name, dataType: column.dataType, value: source?.[index] ?? null }];
  });
}

export function upsertPendingInsertValue(insert: PendingInsert, input: PendingInsertValue): PendingInsert {
  const exists = insert.values.some((value) => value.column === input.column);
  return { ...insert, values: exists
    ? insert.values.map((value) => value.column === input.column ? input : value)
    : [...insert.values, input] };
}

/** Stage, update, or remove an edit when it returns to the original value. */
export function upsertPendingEdit(edits: PendingEdit[], input: Omit<PendingEdit, "id">): PendingEdit[] {
  const id = pendingEditId(input);
  const without = edits.filter((edit) => edit.id !== id);
  if (sameCell(input.original, input.value)) return without;
  return [...without, { ...input, id }];
}

/** Overlay pending values without mutating the query result baseline. */
export function applyPendingEdits(
  rows: CellValue[][],
  columns: QueryColumn[],
  edits: PendingEdit[],
): CellValue[][] {
  if (!edits.length) return rows;
  const next = rows.map((row) => [...row]);
  for (const edit of edits) {
    const pkIndex = columns.findIndex((column) => column.name === edit.pkColumn);
    const valueIndex = columns.findIndex((column) => column.name === edit.column);
    if (pkIndex < 0 || valueIndex < 0) continue;
    const row = next.find((candidate) => sameCell(candidate[pkIndex], edit.pkValue));
    if (row) row[valueIndex] = edit.value;
  }
  return next;
}

/** Parse editor text using PostgreSQL's result type metadata. */
export function parseCellInput(input: string, dataType: string): CellValue {
  if (input.trim().toUpperCase() === "NULL") return null;
  const type = dataType.toLowerCase();
  if (["int8", "bigint"].includes(type)) {
    if (!/^[+-]?\d+$/.test(input.trim())) throw new Error(`Invalid ${type} value`);
    // Keep int8 as a string so keys above 2^53 remain exact.
    return input.trim();
  }
  if (["int2", "int4", "integer", "smallint"].includes(type)) {
    const value = Number(input);
    if (!input.trim() || !Number.isSafeInteger(value)) throw new Error(`Invalid ${type} value`);
    return value;
  }
  if (["numeric", "decimal"].includes(type)) {
    const value = input.trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) throw new Error(`Invalid ${type} value`);
    return value;
  }
  if (["float4", "float8", "real", "double precision"].includes(type)) {
    const value = Number(input);
    if (!input.trim() || !Number.isFinite(value)) throw new Error(`Invalid ${type} value`);
    return value;
  }
  if (["bool", "boolean"].includes(type)) {
    const value = input.trim().toLowerCase();
    if (["true", "t", "1"].includes(value)) return true;
    if (["false", "f", "0"].includes(value)) return false;
    throw new Error("Boolean must be true or false");
  }
  if (["json", "jsonb"].includes(type)) {
    try {
      return JSON.parse(input) as CellValue;
    } catch {
      throw new Error("Invalid JSON value");
    }
  }
  return input;
}

/** Must mirror json_to_sql_literal in src-tauri/src/db/postgres.rs. */
export function sqlLiteral(value: CellValue, dataType = ""): string {
  const type = dataType.toLowerCase();
  if ((type === "json" || type === "jsonb") && value !== null) {
    return `'${JSON.stringify(value).replace(/'/g, "''")}'::${type}`;
  }
  if (value === null) return "NULL";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "number") return String(value);
  if (typeof value === "object") {
    throw new Error(`Structured value requires json/jsonb, not ${dataType}`);
  }
  return `'${value.replace(/'/g, "''")}'`;
}

export function buildUpdateSql(edit: PendingEdit): string {
  return `UPDATE ${quoteIdentifier(edit.schema)}.${quoteIdentifier(edit.table)}\n  SET ${quoteIdentifier(edit.column)} = ${sqlLiteral(edit.value, edit.dataType)}\n  WHERE ${quoteIdentifier(edit.pkColumn)} = ${sqlLiteral(edit.pkValue)};`;
}

export function buildDeleteSql(input: PendingDelete): string {
  return `DELETE FROM ${quoteIdentifier(input.schema)}.${quoteIdentifier(input.table)}\n  WHERE ${quoteIdentifier(input.pkColumn)} = ${sqlLiteral(input.pkValue)};`;
}

export function buildInsertSql(input: PendingInsert): string {
  const table = `${quoteIdentifier(input.schema)}.${quoteIdentifier(input.table)}`;
  if (!input.values.length) return `INSERT INTO ${table}\n  DEFAULT VALUES RETURNING *;`;
  const columns = input.values.map((value) => quoteIdentifier(value.column)).join(", ");
  const values = input.values.map((value) => sqlLiteral(value.value, value.dataType)).join(", ");
  return `INSERT INTO ${table} (${columns})\n  VALUES (${values}) RETURNING *;`;
}

export function buildTransactionSql(edits: PendingEdit[], deletions: PendingDelete[] = [], insertions: PendingInsert[] = []): string {
  if (!edits.length && !deletions.length && !insertions.length) return "-- All changes committed or discarded";
  const statements = [...edits.map(buildUpdateSql), ...deletions.map(buildDeleteSql), ...insertions.map(buildInsertSql)];
  return `BEGIN;\n\n${statements.join("\n\n")}\n\nCOMMIT;`;
}

export function editSummary(edit: PendingEdit): string {
  return `${edit.column}: ${formatCell(edit.original)} → ${formatCell(edit.value)}`;
}
