// @vitest-environment jsdom
import { cleanup, render } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { QueriesProvider, useQueries } from "./queries";

let queries: ReturnType<typeof useQueries>;
function Harness() {
  queries = useQueries();
  return null;
}
function mount() {
  render(() => <QueriesProvider><Harness /></QueriesProvider>);
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("saved query scope", () => {
  it("migrates existing queries to global PostgreSQL queries", () => {
    localStorage.setItem("quak-db.saved-queries.v1", JSON.stringify([{ id: "old", name: "old.sql", sql: "SELECT 1", updatedAt: 1 }]));
    mount();
    expect(queries.saved[0].scope).toEqual({ kind: "global" });
    expect(queries.saved[0].engine).toBe("postgres");
  });

  it("allows the same name in global and connection scopes", () => {
    mount();
    const global = queries.save("shared", "SELECT 1");
    const local = queries.save("shared", "SELECT 2", undefined, { kind: "connection", connectionId: "local" });
    expect(global.id).not.toBe(local.id);
    expect(queries.saved).toHaveLength(2);
    expect(local.engine).toBe("postgres");
  });

  it("moves a query between scopes without changing its identity", () => {
    mount();
    const query = queries.save("local", "SELECT 1", undefined, { kind: "connection", connectionId: "local" }, "postgres");
    queries.setScope(query.id, { kind: "global" });
    expect(queries.saved[0].id).toBe(query.id);
    expect(queries.saved[0].scope).toEqual({ kind: "global" });
    expect(JSON.parse(localStorage.getItem("quak-db.saved-queries.v1")!)[0].scope).toEqual({ kind: "global" });
  });

  it("preserves an existing query's scope and engine when content is saved", () => {
    mount();
    const query = queries.save("mysql", "SELECT 1", undefined, { kind: "connection", connectionId: "mysql" }, "mysql");
    queries.save("mysql", "SELECT 2", query.id);
    expect(queries.saved[0].scope).toEqual({ kind: "connection", connectionId: "mysql" });
    expect(queries.saved[0].engine).toBe("mysql");
    expect(queries.saved[0].sql).toBe("SELECT 2");
  });
});
