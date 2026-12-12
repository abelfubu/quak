import { describe, expect, it } from "vitest";
import { createDbDeepLink, parseDbDeepLink } from "./deepLinks";

describe("quak db deep links", () => {
  it("builds and parses a connection handoff", () => {
    expect(parseDbDeepLink(createDbDeepLink({ connectionId: "local" }))).toEqual({ connectionId: "local" });
  });

  it("builds and parses a saved-query handoff", () => {
    const url = createDbDeepLink({ connectionId: "local db", savedQueryId: "query/1" });
    expect(url).toContain("connection=local+db");
    expect(parseDbDeepLink(url)).toEqual({ connectionId: "local db", savedQueryId: "query/1" });
  });

  it("rejects other schemes, hosts, and routes", () => {
    for (const url of ["https://db/open?connection=local", "quak://gh/open?connection=local", "quak://db/run?connection=local"]) {
      expect(() => parseDbDeepLink(url)).toThrow("Expected quak://db/open");
    }
  });

  it("requires exactly one connection", () => {
    expect(() => parseDbDeepLink("quak://db/open")).toThrow("valid connection");
    expect(() => parseDbDeepLink("quak://db/open?connection=a&connection=b")).toThrow("not be repeated");
  });

  it("rejects duplicate query IDs", () => {
    expect(() => parseDbDeepLink("quak://db/open?connection=a&query=x&query=y")).toThrow("not be repeated");
  });

  it("rejects SQL, credentials, execution flags, and unknown parameters", () => {
    for (const parameter of ["sql=SELECT+1", "password=secret", "run=true", "execute=true", "unknown=x"]) {
      expect(() => parseDbDeepLink(`quak://db/open?connection=a&${parameter}`)).toThrow("Unsupported");
    }
  });

  it("rejects fragments and oversized links", () => {
    expect(() => parseDbDeepLink("quak://db/open?connection=a#run")).toThrow("fragments");
    expect(() => parseDbDeepLink(`quak://db/open?connection=${"a".repeat(5000)}`)).toThrow("too long");
  });
});
