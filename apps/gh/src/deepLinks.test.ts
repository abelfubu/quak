import { describe, it, expect } from "vitest";
import { parseGhDeepLink } from "./deepLinks";

describe("quak gh deep links", () => {
  it("parses only quak gh pull-request URLs", () => {
    expect(parseGhDeepLink("quak://gh/open?repo=quak/suite&number=42")).toEqual({ repo: "quak/suite", number: 42 });
    expect(() => parseGhDeepLink("quak://db/open?connection=local")).toThrow();
    expect(() => parseGhDeepLink("quak://gh/open?repo=missing&number=42")).toThrow();
    expect(() => parseGhDeepLink("quak://gh/open?repo=quak/suite&number=0")).toThrow();
  });
});
