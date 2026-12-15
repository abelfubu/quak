import { describe, expect, it, vi } from "vitest";
import { parsePr, resolveCommand, run, VERSION } from "./main.js";


describe("quak CLI", () => {
  it("opens each app without arguments", () => {
    expect(resolveCommand(["db"])).toHaveProperty("message");
    expect(resolveCommand(["gh"])).toEqual({ app: "gh" });
    expect(resolveCommand(["review"])).toEqual({ app: "review" });
  });

  it("builds validated GitHub deep links", () => {
    expect(parsePr("owner/repo#123")).toEqual({ repo: "owner/repo", number: 123 });
    expect(resolveCommand(["gh", "owner/repo#123"])).toEqual({ app: "gh", url: "quak://gh/open?repo=owner%2Frepo&number=123" });
    expect(resolveCommand(["review", "owner/repo#123"])).toEqual({ app: "review", url: "quak://review/open?repo=owner%2Frepo&number=123&source=github" });
    for (const value of ["123", "owner/repo", "owner/repo#0", "https://github.com/owner/repo/pull/1"]) {
      expect(() => parsePr(value)).toThrow("owner/repo#123");
    }
  });

  it("builds database and agent deep links", () => {
    expect(resolveCommand(["db", "open", "local dev"])).toEqual({ app: "db", url: "quak://db/open?connection=local+dev" });
    expect(resolveCommand(["db", "connections", "list"])).toEqual({ database: ["connections", "list"] });
    expect(resolveCommand(["review", "agent", "task-1"])).toEqual({ app: "review", url: "quak://review/open?source=agent&review=task-1&origin=quak&title=Agent+task-1" });
  });

  it("prints help/version and rejects extra arguments", async () => {
    expect(resolveCommand([])).toHaveProperty("message");
    expect(resolveCommand(["version"])).toEqual({ message: VERSION });
    expect(() => resolveCommand(["unknown"])).toThrow("Unknown command");
    expect(() => resolveCommand(["gh", "owner/repo#1", "extra"])).toThrow("Too many arguments");
    const open = vi.fn().mockResolvedValue(undefined);
    await run(["review", "owner/repo#1"], open);
    expect(open).toHaveBeenCalledWith("review", "quak://review/open?repo=owner%2Frepo&number=1&source=github");
    const database = vi.fn().mockResolvedValue(undefined);
    await run(["db", "query", "-c", "local", "SELECT 1"], open, database);
    expect(database).toHaveBeenCalledWith(["query", "-c", "local", "SELECT 1"]);
    expect(open).not.toHaveBeenCalledWith("db");
  });
});
