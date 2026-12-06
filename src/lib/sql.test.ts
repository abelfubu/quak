import { describe, expect, it } from "vitest";
import {
  buildTableQuery,
  formatCell,
  quoteIdentifier,
  rowToObject,
  rowToTsv,
} from "./sql";

describe("SQL table helpers", () => {
  it("quotes identifiers and embedded quotes", () => {
    expect(quoteIdentifier('odd"table')).toBe('"odd""table"');
    expect(buildTableQuery("public", "users", "")).toBe('SELECT * FROM "public"."users"');
  });

  it("adds an intentional raw SQL filter", () => {
    expect(buildTableQuery("public", "orders", " status = 'paid' ORDER BY id ")).toBe(
      "SELECT * FROM \"public\".\"orders\" WHERE status = 'paid' ORDER BY id",
    );
  });

  it("maps rows to objects and copy formats", () => {
    const columns = [
      { name: "id", dataType: "int4" },
      { name: "meta", dataType: "jsonb" },
      { name: "deleted_at", dataType: "timestamptz" },
    ];
    const row = [1, { active: true }, null];
    expect(rowToObject(columns, row)).toEqual({ id: 1, meta: { active: true }, deleted_at: null });
    expect(rowToTsv(row)).toBe('1\t{"active":true}\tNULL');
    expect(formatCell(null)).toBe("NULL");
  });
});
