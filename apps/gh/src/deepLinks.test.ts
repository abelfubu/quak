import { describe, it, expect } from "vitest";
import { parseGhBrowserSelection, parseGhDeepLink } from "./deepLinks";

describe("quak gh deep links", () => {
  it("parses only quak gh pull-request URLs", () => {
    expect(parseGhDeepLink("quak://gh/open?repo=quak/suite&number=42")).toEqual({ repo: "quak/suite", number: 42 });
    expect(() => parseGhDeepLink("quak://db/open?connection=local")).toThrow();
    expect(() => parseGhDeepLink("quak://gh/open?repo=missing&number=42")).toThrow();
    expect(() => parseGhDeepLink("quak://gh/open?repo=quak/suite&number=0")).toThrow();
  });
});

describe("parseGhBrowserSelection", () => {
  it("returns null when no selection parameters are present", () => {
    expect(parseGhBrowserSelection("")).toBeNull();
    expect(parseGhBrowserSelection("?token=abc")).toBeNull();
  });

  it("reads repo and number from browser query parameters", () => {
    expect(parseGhBrowserSelection("?repo=quak%2Fsuite&number=42")).toEqual({ repo: "quak/suite", number: 42 });
    expect(parseGhBrowserSelection("?token=abc&repo=quak%2Fsuite&number=7&other=1")).toEqual({ repo: "quak/suite", number: 7 });
  });

  it("rejects malformed selections like deep links", () => {
    expect(() => parseGhBrowserSelection("?repo=quak%2Fsuite")).toThrow("Invalid repository or PR number");
    expect(() => parseGhBrowserSelection("?number=42")).toThrow("Invalid repository or PR number");
    expect(() => parseGhBrowserSelection("?repo=quak%2Fsuite&number=0")).toThrow("Invalid repository or PR number");
    expect(() => parseGhBrowserSelection("?repo=bad&number=1")).toThrow("Invalid repository or PR number");
  });
});
