import { describe, expect, it } from "vitest";
import { referencedTables } from "./sqlCompletion";

describe("SQL completion table references", () => {
  it("finds tables after FROM, JOIN, UPDATE, and INTO", () => {
    expect(referencedTables(`
      SELECT * FROM public.users u
      JOIN "orders" o ON o.user_id = u.id;
      UPDATE accounts SET active = true;
      INSERT INTO audit_log VALUES (1);
    `)).toEqual(["users", "orders", "accounts", "audit_log"]);
  });

  it("preserves exact mixed-case and escaped quoted identifiers", () => {
    expect(referencedTables('SELECT * FROM public."orderItems" JOIN "sales"."odd""Table" ON true')).toEqual(["orderItems", 'odd"Table']);
  });

  it("ignores relation keywords in strings, comments, and dollar-quoted bodies", () => {
    expect(referencedTables(`
      SELECT 'FROM fakeTable', $$ FROM anotherFake $$, $tag$ JOIN ignored $tag$
      -- FROM commentFake
      /* JOIN blockFake */
      FROM "realTable"
    `)).toEqual(["realTable"]);
  });

  it("deduplicates references and ignores keywords without tables", () => {
    expect(referencedTables("SELECT * FROM users; SELECT * FROM users; SELECT 1")).toEqual(["users"]);
  });
});
