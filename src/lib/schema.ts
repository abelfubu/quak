import type { ColumnInfo } from "./sql";

export type { ColumnInfo };

export interface IndexInfo {
  name: string;
  method: string;
  unique: boolean;
  sizeBytes: number;
  definition: string;
}

export interface ConstraintInfo {
  name: string;
  kind: "primary" | "foreign" | "unique" | "check";
  definition: string;
}

export interface SelectedColumn {
  column: ColumnInfo;
  indexes: IndexInfo[];
}

export interface TableSchema {
  columns: ColumnInfo[];
  indexes: IndexInfo[];
  constraints: ConstraintInfo[];
  ddl: string;
}

/** Index columns and sort options, without the CREATE INDEX prefix. */
export function indexColumns(definition: string): string {
  const start = definition.indexOf("(");
  const end = definition.lastIndexOf(")");
  return start >= 0 && end > start ? `(${definition.slice(start + 1, end)})` : "—";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

export function constraintLabel(kind: ConstraintInfo["kind"]): string {
  return { primary: "PRIMARY KEY", foreign: "FOREIGN KEY", unique: "UNIQUE", check: "CHECK" }[kind];
}

export function indexesForColumn(schema: TableSchema, column: ColumnInfo): IndexInfo[] {
  return schema.indexes.filter((index) => {
    const list = indexColumns(index.definition).slice(1, -1);
    return list.split(",").some((part) => {
      const expression = part.trim().match(/^"(?:[^"]|"")*"|^\S+/)?.[0] ?? "";
      const name = expression.startsWith('"') ? expression.slice(1, -1).replace(/""/g, '"') : expression;
      return name === column.name;
    });
  });
}
