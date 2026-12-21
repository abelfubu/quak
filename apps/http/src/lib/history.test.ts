import { describe, expect, it } from "vitest";
import { historyStorageKey, trimHistory, type HttpHistoryEntry } from "./history";

const entry = (id: string): HttpHistoryEntry => ({
  id, createdAt: 1, path: "requests/health.http",
  request: { method: "GET", url: "https://example.com", headers: {}, body: "" },
  response: { status: 200, statusText: "OK", headers: {}, body: "{}", elapsedMs: 1 },
});

describe("HTTP history", () => {
  it("uses a project-specific storage key", () => {
    expect(historyStorageKey("/work/api")).toContain("/work/api");
  });

  it("keeps the newest twenty responses", () => {
    expect(trimHistory(Array.from({ length: 25 }, (_, index) => entry(String(index)))).map((item) => item.id)).toEqual(Array.from({ length: 20 }, (_, index) => String(index)));
  });
});
