import { describe, expect, it } from "vitest";
import { statementAtCursor } from "./sqlStatements";

const at = (sql: string, needle: string, within = 0) => statementAtCursor(sql, sql.indexOf(needle) + within);

describe("statementAtCursor", () => {
  it("selects only the statement under the cursor", () => {
    const sql = "SELECT 1;\nSELECT * FROM users;\nSELECT 3";
    expect(at(sql, "SELECT 1")).toBe("SELECT 1;");
    expect(at(sql, "SELECT *")).toBe("SELECT * FROM users;");
    expect(at(sql, "SELECT 3")).toBe("SELECT 3");
  });

  it("keeps a cursor on the delimiter with the preceding statement", () => {
    const sql = "SELECT 1; SELECT 2";
    expect(statementAtCursor(sql, 8)).toBe("SELECT 1;");
  });

  it("ignores semicolons in strings, quoted identifiers, and comments", () => {
    const sql = `SELECT ';' AS value, "semi;column", \`tick;column\`;\n-- comment;\nSELECT 2 /* block; /* nested; */ still comment */;`;
    expect(at(sql, "SELECT ';'")).toContain(`';' AS value`);
    expect(at(sql, "SELECT 2")).toBe("-- comment;\nSELECT 2 /* block; /* nested; */ still comment */;");
  });

  it("ignores semicolons inside PostgreSQL dollar-quoted bodies", () => {
    const sql = "DO $body$ BEGIN PERFORM ';'; END $body$;\nSELECT 2";
    expect(at(sql, "DO $body$")).toBe("DO $body$ BEGIN PERFORM ';'; END $body$;");
    expect(at(sql, "SELECT 2")).toBe("SELECT 2");
  });

  it("handles escaped quotes and returns empty for trailing whitespace", () => {
    expect(at("SELECT 'it''s; fine'", "SELECT")).toBe("SELECT 'it''s; fine'");
    expect(statementAtCursor("SELECT 1;  \n", 12)).toBe("");
    expect(statementAtCursor("SELECT 1;  \n", 11)).toBe("");
  });
});
