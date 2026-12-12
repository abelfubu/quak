// @vitest-environment jsdom
import { cleanup, render } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HistoryProvider, useHistory } from "./history";

let history: ReturnType<typeof useHistory>;
function Harness() {
  history = useHistory();
  return null;
}

beforeEach(() => {
  localStorage.clear();
  render(() => <HistoryProvider><Harness /></HistoryProvider>);
});
afterEach(cleanup);

describe("query history", () => {
  it("persists successful and failed executions per connection", () => {
    history.record({ connId: "a", sql: "SELECT 1", kind: "query", durationMs: 2.5, rowCount: 1 });
    history.record({ connId: "b", sql: "SELECT broken", kind: "query", error: "syntax error" });
    expect(history.forConnection("a")[0].rowCount).toBe(1);
    expect(history.forConnection("b")[0].error).toBe("syntax error");
    expect(history.forConnection("missing")).toEqual([]);
    expect(JSON.parse(localStorage.getItem("quak.history.v1")!)).toHaveLength(2);
  });

  it("keeps the latest 100 entries for each connection", () => {
    for (let index = 0; index < 105; index++) {
      history.record({ connId: "a", sql: `SELECT ${index}`, kind: "query" });
    }
    history.record({ connId: "b", sql: "SELECT other", kind: "query" });
    expect(history.forConnection("a")).toHaveLength(100);
    expect(history.forConnection("a")[0].sql).toBe("SELECT 104");
    expect(history.forConnection("a").some((entry) => entry.sql === "SELECT 0")).toBe(false);
    expect(history.forConnection("b")).toHaveLength(1);
  });

  it("deletes one entry or clears one connection without touching another", () => {
    const first = history.record({ connId: "a", sql: "SELECT 1", kind: "query" });
    history.record({ connId: "a", sql: "SELECT 2", kind: "query" });
    history.record({ connId: "b", sql: "SELECT 3", kind: "query" });
    history.remove(first.id);
    expect(history.forConnection("a").map((entry) => entry.sql)).toEqual(["SELECT 2"]);
    history.clear("a");
    expect(history.forConnection("a")).toEqual([]);
    expect(history.forConnection("b")).toHaveLength(1);
  });
});
