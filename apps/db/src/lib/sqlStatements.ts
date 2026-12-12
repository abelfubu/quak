/** A semicolon-delimited SQL range. Offsets use JavaScript string positions. */
interface StatementRange {
  start: number;
  end: number;
  text: string;
}

function dollarTagAt(sql: string, offset: number): string | null {
  const match = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(offset));
  return match?.[0] ?? null;
}

/** Split only on executable semicolons, not quoted/commented semicolons. */
function statementRanges(sql: string): StatementRange[] {
  const ranges: StatementRange[] = [];
  let start = 0;
  let state: "normal" | "single" | "double" | "backtick" | "line" | "block" | "dollar" = "normal";
  let blockDepth = 0;
  let dollarTag = "";
  const push = (end: number) => ranges.push({ start, end, text: sql.slice(start, end).trim() });

  for (let index = 0; index < sql.length; index++) {
    const char = sql[index];
    const next = sql[index + 1];
    if (state === "line") {
      if (char === "\n") state = "normal";
      continue;
    }
    if (state === "block") {
      if (char === "/" && next === "*") { blockDepth++; index++; }
      else if (char === "*" && next === "/") {
        blockDepth--;
        index++;
        if (!blockDepth) state = "normal";
      }
      continue;
    }
    if (state === "dollar") {
      if (sql.startsWith(dollarTag, index)) {
        index += dollarTag.length - 1;
        state = "normal";
      }
      continue;
    }
    if (state !== "normal") {
      const quote = state === "single" ? "'" : state === "double" ? '"' : "`";
      if (char === "\\" && state !== "double" && index + 1 < sql.length) index++;
      else if (char === quote) {
        if (next === quote) index++;
        else state = "normal";
      }
      continue;
    }

    if (char === "'") state = "single";
    else if (char === '"') state = "double";
    else if (char === "`") state = "backtick";
    else if (char === "-" && next === "-") { state = "line"; index++; }
    else if (char === "/" && next === "*") { state = "block"; blockDepth = 1; index++; }
    else if (char === "$") {
      const tag = dollarTagAt(sql, index);
      if (tag) { state = "dollar"; dollarTag = tag; index += tag.length - 1; }
    } else if (char === ";") {
      push(index + 1);
      start = index + 1;
    }
  }
  push(sql.length);
  return ranges;
}

/**
 * Return the statement at the cursor, without executing surrounding statements.
 * A cursor on a semicolon belongs to the statement before that delimiter.
 */
export function statementAtCursor(sql: string, cursor: number): string {
  const offset = Math.max(0, Math.min(cursor, sql.length));
  for (const range of statementRanges(sql)) {
    if (offset >= range.start && offset <= range.end) {
      if (range.text) return range.text;
    }
  }
  return "";
}
