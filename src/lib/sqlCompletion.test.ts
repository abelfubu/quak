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

  it("deduplicates references and ignores keywords without tables", () => {
    expect(referencedTables("SELECT * FROM users; SELECT * FROM users; SELECT 1")).toEqual(["users"]);
  });
});
