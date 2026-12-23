import { describe, expect, it, vi } from "vitest";
import { launchGhBrowser } from "./gh-browser.js";
import { launch, parsePr, resolveCommand, rexArgs, run, shouldUseRex, VERSION } from "./main.js";

vi.mock("./gh-browser.js", () => ({ launchGhBrowser: vi.fn().mockResolvedValue(undefined) }));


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
    expect(resolveCommand(["review", "gh", "owner/repo#123"])).toEqual({ app: "review", url: "quak://review/open?repo=owner%2Frepo&number=123&source=github" });
    expect(resolveCommand(["review", "help"])).toHaveProperty("message");
    for (const value of ["123", "owner/repo", "owner/repo#0", "https://github.com/owner/repo/pull/1"]) {
      expect(() => parsePr(value)).toThrow("owner/repo#123");
    }
  });

  it("builds database and agent deep links", () => {
    expect(resolveCommand(["db", "open", "local dev"])).toEqual({ app: "db", url: "quak://db/open?connection=local+dev" });
    expect(resolveCommand(["db", "connections", "list"])).toEqual({ database: ["connections", "list"] });
    expect(resolveCommand(["review", "agent", "task-1"])).toEqual({ app: "review", url: "quak://review/open?source=agent&review=task-1&origin=quak&title=Agent+task-1" });
  });

  it("resolves unified skill installation commands", () => {
    expect(resolveCommand(["review", "skill", "--harness", "pi"])).toEqual({ skill: { name: "quakreview", harnesses: ["pi"], all: false, remove: false, print: false, skillsDir: undefined } });
    expect(resolveCommand(["skills", "install", "quakgh", "--all"])).toMatchObject({ skill: { name: "quakgh", all: true } });
  });

  it("resolves remote agent review downloads", () => {
    expect(resolveCommand(["review", "agent", "--from-url", "http://127.0.0.1:50304/review.json", "--id", "remote-1", "--client", "pi"])).toMatchObject({ remoteReview: { id: "remote-1", origin: "pi" } });
  });

  it("downloads a remote review before opening its deep link", async () => {
    const open = vi.fn().mockResolvedValue(undefined);
    const fetchReview = vi.fn().mockResolvedValue("/tmp/remote-1.json");
    await run(["review", "agent", "--from-url", "http://127.0.0.1:50304/review.json", "--id", "remote-1", "--client", "pi"], open, vi.fn(), fetchReview);
    expect(fetchReview).toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith("review", "quak://review/open?source=agent&review=remote-1&origin=pi&title=Agent+remote-1");
    expect(fetchReview.mock.invocationCallOrder[0]).toBeLessThan(open.mock.invocationCallOrder[0]);
  });

  it("resolves remote serving and feedback commands", () => {
    expect(resolveCommand(["review", "serve", "--host", "work", "--id", "remote-1"])).toMatchObject({ serve: { host: "work", id: "remote-1" } });
    expect(resolveCommand(["review", "feedback", "--id", "remote-1", "--to", "work"])).toEqual({ feedback: { id: "remote-1", to: "work" } });
  });

  it("uses Rex client targeting when running inside Rex", () => {
    expect(shouldUseRex({})).toBe(false);
    expect(shouldUseRex({ REX_BLOCK: "block:1" })).toBe(true);
    expect(rexArgs("review", "quak://review/open?source=agent&review=task-1", { REX_BLOCK: "block:1" })).toEqual(["open", "quak://review/open?source=agent&review=task-1"]);
    expect(rexArgs("gh", undefined, { REX_CLIENT: "work-mac" })).toEqual(["-C", "work-mac", "open", "/Applications/Quak GH.app"]);
    expect(rexArgs("review", "quak://review/open", { QUAK_REX_CLIENT: "home-mac" })).toEqual(["-C", "home-mac", "open", "quak://review/open"]);
  });

  it("serves quak gh through the loopback browser inside Rex", async () => {
    const saved = { REX_BLOCK: process.env.REX_BLOCK, REX_CLIENT: process.env.REX_CLIENT, QUAK_REX_CLIENT: process.env.QUAK_REX_CLIENT };
    process.env.REX_BLOCK = "block:1";
    delete process.env.REX_CLIENT;
    delete process.env.QUAK_REX_CLIENT;
    try {
      await launch("gh");
      expect(launchGhBrowser).toHaveBeenCalledWith(undefined);
      await launch("gh", "quak://gh/open?repo=owner%2Frepo&number=123");
      expect(launchGhBrowser).toHaveBeenLastCalledWith("quak://gh/open?repo=owner%2Frepo&number=123");
      const open = vi.fn().mockResolvedValue(undefined);
      await run(["review", "owner/repo#1"], open);
      expect(open).toHaveBeenCalledWith("review", "quak://review/open?repo=owner%2Frepo&number=1&source=github");
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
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
    expect(database).toHaveBeenCalledWith(["query", "-c", "local", "-q", "SELECT 1"]);
    await run(["db", "query", "-c", "local", "-q", "SELECT 1"], open, database);
    expect(database).toHaveBeenLastCalledWith(["query", "-c", "local", "-q", "SELECT 1"]);
    expect(open).not.toHaveBeenCalledWith("db");
  });
});
