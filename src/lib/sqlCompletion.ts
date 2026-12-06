export type SqlCompletionKind = "Keyword" | "Table" | "View" | "Column";

export interface SqlCompletionItem {
  label: string;
  kind: SqlCompletionKind;
  detail?: string;
  insertText?: string;
}

export const SQL_KEYWORDS = [
  "SELECT", "FROM", "WHERE", "JOIN", "LEFT JOIN", "INNER JOIN", "GROUP BY",
  "ORDER BY", "HAVING", "LIMIT", "OFFSET", "INSERT INTO", "VALUES", "UPDATE",
  "SET", "DELETE FROM", "RETURNING", "WITH", "AS", "DISTINCT", "UNION ALL",
  "CREATE TABLE", "ALTER TABLE", "DROP TABLE", "EXPLAIN", "ANALYZE",
].map((label) => ({ label, kind: "Keyword" as const }));

/** Tables referenced by the buffer; column metadata loads only for these. */
export function referencedTables(sql: string): string[] {
  const tables = new Set<string>();
  const pattern = /\b(?:from|join|update|into)\s+(?:only\s+)?(?:["\w]+\.)?"?([\w]+)"?/gi;
  for (const match of sql.matchAll(pattern)) tables.add(match[1]);
  return [...tables];
}
