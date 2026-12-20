import { describe, expect, it } from "vitest";
import { httpDiagnostics } from "./intellisense";

describe("httpDiagnostics", () => {
  it("accepts a request with known environment variables", () => {
    expect(httpDiagnostics("GET {{host}}/health\nAccept: application/json", { host: "http://localhost" })).toEqual([]);
  });

  it("reports unsupported methods and unknown variables", () => {
    const markers = httpDiagnostics("BREW {{host}}/health\nX-Token: {{missing}}", { host: "http://localhost" });
    expect(markers.some((marker) => marker.severity === "error" && marker.message.includes("method"))).toBe(true);
    expect(markers.some((marker) => marker.message === "Unknown environment variable: missing")).toBe(true);
  });

  it("reports missing request lines", () => {
    expect(httpDiagnostics("# only a comment", {})).toEqual([expect.objectContaining({ severity: "error" })]);
  });
});
