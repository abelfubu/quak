import { describe, expect, it } from "vitest";
import { defaultRowTypeName, generateRowType } from "./rowType";

const columns = [
  { name: "id", dataType: "int8" },
  { name: "userId", dataType: "text" },
  { name: "profile", dataType: "jsonb" },
];

describe("row type generation", () => {
  it("creates stable names from table and query tabs", () => {
    expect(defaultRowTypeName("public.order_items")).toBe("OrderItemsRow");
    expect(defaultRowTypeName("public.users • schema")).toBe("UsersRow");
    expect(defaultRowTypeName("Query 1")).toBe("Query1Row");
    expect(defaultRowTypeName("123 rows")).toBe("Result123RowsRow");
  });

  it("generates TypeScript interfaces without runtime converters", async () => {
    const output = await generateRowType(columns, [1, "42", { active: true }], "typescript", "UserRow");
    expect(output).toContain("export interface UserRow");
    expect(output).toContain("userId:");
    expect(output).toContain("active: boolean");
    expect(output).not.toContain("class Convert");
  });

  it("uses the target language's native type syntax", async () => {
    const output = await generateRowType(columns.slice(0, 2), [1, "42"], "rust", "UserRow");
    expect(output).toContain("pub struct UserRow");
    expect(output).toContain("user_id");
  });
  it("generates ordered Zod schemas and supports additional quicktype languages", async () => {
    const zod = await generateRowType(columns, [1, "42", { active: true }], "zod", "UserRow");
    expect(zod).toContain('import { z } from "zod"');
    expect(zod).toContain("z.object");
    expect(zod).toContain('"active": z.boolean()');
    const elixir = await generateRowType(columns.slice(0, 2), [1, "42"], "elixir", "UserRow");
    expect(elixir).toContain("defmodule");
  });
});
