import { describe, expect, it } from "vitest";
import { parseDotEnv, parseHttp, parseRequests, prettyJson, requestAtLine, responseIsJson, substitute } from "./http";

describe("HTTP request parser", () => {
  it("parses methods, variables, headers, and JSON bodies", () => {
    expect(parseHttp("POST {{host}}/users\nContent-Type: application/json\nAuthorization: Bearer {{token}}\n\n{\"name\":\"Ada\"}", { host: "https://example.com", token: "abc" })).toEqual({
      method: "POST", url: "https://example.com/users", headers: { "Content-Type": "application/json", Authorization: "Bearer abc" }, body: "{\"name\":\"Ada\"}",
    });
  });

  it("accepts all supported HTTP methods", () => {
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
      expect(parseHttp(`${method} https://example.com`).method).toBe(method);
    }
  });

  it("supports REST Client named variables in request lines, headers, and bodies", () => {
    expect(parseHttp("// @name baseUrl = {{host}}/v1\n// @name token = local-token\nPOST {{baseUrl}}/users\nAuthorization: Bearer {{token}}\n\n{\"token\":\"{{token}}\"}", { host: "https://example.com" })).toEqual({
      method: "POST", url: "https://example.com/v1/users", headers: { Authorization: "Bearer local-token" }, body: "{\"token\":\"local-token\"}",
    });
  });

  it("supports dotenv values and dotenv references", () => {
    expect(parseDotEnv("# comment\nHOST=http://localhost:3000\nexport TOKEN=\"secret-token\"\n")).toEqual({ HOST: "http://localhost:3000", TOKEN: "secret-token" });
    expect(parseHttp("GET {{$dotenv HOST}}/health\nAuthorization: Bearer {{$dotenv TOKEN}}", { HOST: "http://localhost:3000", TOKEN: "secret-token" })).toMatchObject({ url: "http://localhost:3000/health", headers: { Authorization: "Bearer secret-token" } });
  });

  it("splits REST Client ### documents and selects the cursor request", () => {
    const source = "GET https://example.com/health\n\n### Create user\nPOST https://example.com/users\nContent-Type: application/json\n\n{\"name\":\"Ada\"}\n\n###\nDELETE https://example.com/users/1";
    const requests = parseRequests(source);
    expect(requests.map((segment) => segment.request.method)).toEqual(["GET", "POST", "DELETE"]);
    expect(requestAtLine(source, 5).url).toBe("https://example.com/users");
    expect(requestAtLine(source, 1).method).toBe("GET");
    expect(requestAtLine(source, 99).method).toBe("DELETE");
  });

  it("rejects unsupported methods", () => {
    expect(() => parseHttp("TRACE https://example.com")).toThrow("Unsupported HTTP method");
  });

  it("leaves unknown variables visible", () => {
    expect(substitute("{{host}}/health", {})).toBe("{{host}}/health");
  });
});

describe("response helpers", () => {
  it("pretty prints JSON and identifies JSON responses", () => {
    expect(prettyJson('{"ok":true}')).toBe('{\n  "ok": true\n}');
    expect(responseIsJson({ status: 200, statusText: "OK", headers: { "content-type": "application/json" }, body: "{}", elapsedMs: 1 })).toBe(true);
  });
});
