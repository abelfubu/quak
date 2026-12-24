import { describe, expect, it } from "vitest";
import {
  applyPendingEdits,
  buildDeleteSql,
  buildInsertSql,
  buildTransactionSql,
  initialInsertValues,
  parseCellInput,
  pendingEditId,
  upsertPendingEdit,
  upsertPendingInsertValue,
  type PendingDelete,
  type PendingEdit,
  type PendingInsert,
} from "./edits";
import type { ColumnInfo } from "./sql";

const base: Omit<PendingEdit, "id"> = {
  connId: "local",
  schema: "public",
  table: "orders",
  pkColumn: "id",
  pkValue: 10,
  column: "status",
  dataType: "text",
  original: "pending",
  value: "paid",
};

describe("pending edits", () => {
  it("stages, updates, and reverts a cell", () => {
    const staged = upsertPendingEdit([], base);
    expect(staged).toHaveLength(1);
    const updated = upsertPendingEdit(staged, { ...base, value: "shipped" });
    expect(updated).toHaveLength(1);
    expect(updated[0].value).toBe("shipped");
    expect(upsertPendingEdit(updated, { ...base, value: "pending" })).toHaveLength(0);
  });

  it("keeps equal primary keys in different connections separate", () => {
    expect(pendingEditId(base)).not.toBe(pendingEditId({ ...base, connId: "prod" }));
  });

  it("overlays the correct primary-key row without mutating the baseline", () => {
    const rows = [[1, "pending"], [2, "paid"]];
    const next = applyPendingEdits(rows, [
      { name: "id", dataType: "int4" },
      { name: "status", dataType: "text" },
    ], [{ ...base, id: "edit", pkValue: 2, value: "returned" }]);
    expect(next).toEqual([[1, "pending"], [2, "returned"]]);
    expect(rows).toEqual([[1, "pending"], [2, "paid"]]);
  });

  it("parses typed values and rejects invalid input", () => {
    expect(parseCellInput("42", "int4")).toBe(42);
    expect(parseCellInput("9007199254740993", "int8")).toBe("9007199254740993");
  expect(parseCellInput("9007199254740993.123456789", "numeric")).toBe("9007199254740993.123456789");
  expect(parseCellInput("1.25e10", "decimal")).toBe("1.25e10");
    expect(parseCellInput("true", "bool")).toBe(true);
    expect(parseCellInput('{"paid":true}', "jsonb")).toEqual({ paid: true });
    expect(parseCellInput("NULL", "text")).toBeNull();
    expect(parseCellInput("", "text")).toBe("");
    expect(() => parseCellInput("", "numeric")).toThrow("Invalid numeric");
  expect(() => parseCellInput("1.5", "int4")).toThrow("Invalid int4");
    expect(() => parseCellInput("1.5", "int8")).toThrow("Invalid int8");
    expect(() => parseCellInput("yes", "bool")).toThrow("Boolean");
    expect(() => parseCellInput("{", "json")).toThrow("Invalid JSON");
  });

  it("generates the same escaped transaction shape as the backend", () => {
    const sql = buildTransactionSql([
      { ...base, id: "1", value: "customer's" },
      { ...base, id: "2", column: "meta", dataType: "jsonb", original: null, value: { source: "app" } },
    ]);
    expect(sql).toContain('UPDATE "public"."orders"');
    expect(sql).toContain("SET \"status\" = 'customer''s'");
    expect(sql).toContain("SET \"meta\" = '{\"\"source\"\":\"\"app\"\"}'::jsonb".replace(/""/g, '"'));
    expect(sql).toContain('WHERE "id" = 10;');
    expect(sql).toMatch(/^BEGIN;[\s\S]*COMMIT;$/);
  });

  it("stages typed, quoted row deletes in the same transaction preview", () => {
    const deletion: PendingDelete = {
      id: "delete-1", connId: "local", schema: "public", table: "orderItems",
      pkColumn: "orderId", pkValue: "9007199254740993",
    };
    expect(buildDeleteSql(deletion)).toBe(
      'DELETE FROM "public"."orderItems"\n  WHERE "orderId" = \'9007199254740993\';',
    );
    const sql = buildTransactionSql([{ ...base, id: "edit-1" }], [deletion]);
    expect(sql).toContain('UPDATE "public"."orders"');
    expect(sql).toContain('DELETE FROM "public"."orderItems"');
    expect(sql).toMatch(/^BEGIN;[\s\S]*COMMIT;$/);
  });

  it("stages inserts without database defaults, generated columns, or duplicated keys", () => {
    const columns: ColumnInfo[] = [
      { name: "id", dataType: "int8", nullable: false, default: "nextval('users_id_seq')", isPk: true, isFk: false },
      { name: "name", dataType: "text", nullable: false, default: null, isPk: false, isFk: false },
      { name: "slug", dataType: "text", nullable: false, default: null, isPk: false, isFk: false, isGenerated: true },
    ];
    expect(initialInsertValues(columns)).toEqual([{ column: "name", dataType: "text", value: null }]);
    expect(initialInsertValues(columns, ["1", "alice", "alice-slug"])).toEqual([{ column: "name", dataType: "text", value: "alice" }]);
  });

  it("updates draft values and previews INSERT RETURNING with database defaults", () => {
    const insert: PendingInsert = { id: "insert-1", connId: "local", schema: "public", table: "orderItems", values: [] };
    const updated = upsertPendingInsertValue(insert, { column: "orderId", dataType: "int8", value: "9007199254740993" });
    expect(buildInsertSql(updated)).toBe('INSERT INTO "public"."orderItems" ("orderId")\n  VALUES (\'9007199254740993\') RETURNING *;');
    expect(buildInsertSql(insert)).toContain("DEFAULT VALUES RETURNING *");
    expect(buildTransactionSql([], [], [updated])).toContain("INSERT INTO");
  });
});
