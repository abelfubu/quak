import { describe, expect, it, vi } from "vitest";
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { getVersion as tauriGetVersion } from "@tauri-apps/api/app";
import {
  createBrowserTransport,
  createGhTransport,
  isValidGhToken,
  type BrowserHistoryLike,
  type BrowserLocationLike,
} from "./transport";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn() }));

// Base64url of 32 zero bytes: 43 URL-safe characters, matching the token the
// loopback server generates from 32 cryptographically random bytes.
const VALID_TOKEN = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

function fakeLocation(search: string): BrowserLocationLike {
  return { search, pathname: "/inbox", hash: "" };
}

type FetchMock = ReturnType<typeof vi.fn>;

function browserOptions(search: string, fetchFn: FetchMock) {
  const history: BrowserHistoryLike = { replaceState: vi.fn() };
  return { location: fakeLocation(search), history, fetchFn: fetchFn as unknown as typeof fetch };
}

function requestArgs(fetchFn: FetchMock): [string, RequestInit] {
  return fetchFn.mock.calls[0] as unknown as [string, RequestInit];
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("gh transport selection", () => {
  it("uses the Tauri transport when __TAURI_INTERNALS__ exists, like the E2E mock", async () => {
    vi.mocked(tauriInvoke).mockResolvedValue("native-result");
    vi.mocked(tauriGetVersion).mockResolvedValue("1.2.3");
    const transport = createGhTransport({ __TAURI_INTERNALS__: {} });

    await expect(transport.invoke("search_prs", { forceRefresh: true })).resolves.toBe("native-result");
    expect(tauriInvoke).toHaveBeenCalledWith("search_prs", { forceRefresh: true });
    await expect(transport.getVersion()).resolves.toBe("1.2.3");
    expect(tauriGetVersion).toHaveBeenCalledTimes(1);
  });

  it("keeps the native String error behavior", async () => {
    vi.mocked(tauriInvoke).mockRejectedValue("native failure");
    const transport = createGhTransport({ __TAURI_INTERNALS__: {} });
    await expect(transport.invoke("merge_pr")).rejects.toBe("native failure");
  });

  it("falls back to the browser transport without __TAURI_INTERNALS__", () => {
    expect(() => createGhTransport({})).toThrow(/token/i);
  });
});

describe("gh browser token validation", () => {
  it("accepts only the 43-character URL-safe base64 form of 32 bytes", () => {
    expect(isValidGhToken(VALID_TOKEN)).toBe(true);
    expect(isValidGhToken("AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA")).toBe(true);
    expect(isValidGhToken("")).toBe(false);
    expect(isValidGhToken("abc")).toBe(false);
    expect(isValidGhToken(`${VALID_TOKEN}=`)).toBe(false);
    expect(isValidGhToken(`${VALID_TOKEN}A`)).toBe(false);
    expect(isValidGhToken(`+${VALID_TOKEN.slice(1)}`)).toBe(false);
    expect(isValidGhToken(`/${VALID_TOKEN.slice(1)}`)).toBe(false);
    expect(isValidGhToken(` ${VALID_TOKEN.slice(1)}`)).toBe(false);
  });

  it("rejects noncanonical encodings whose unused trailing bits are nonzero", () => {
    // The final character only carries 4 payload bits; atob ignores the
    // unused low bits, so decode+re-encode must reject nonzero ones.
    expect(isValidGhToken(`${VALID_TOKEN.slice(0, 42)}B`)).toBe(false);
    expect(isValidGhToken(`${VALID_TOKEN.slice(0, 42)}_`)).toBe(false);
    // Canonical final characters (low bits zero) still pass.
    expect(isValidGhToken(`${VALID_TOKEN.slice(0, 42)}E`)).toBe(true);
    expect(isValidGhToken(`${VALID_TOKEN.slice(0, 42)}Q`)).toBe(true);
  });

  it("rejects a noncanonical token before any fetch", () => {
    const fetchFn = vi.fn();
    const options = browserOptions(`?token=${VALID_TOKEN.slice(0, 42)}B`, fetchFn);
    expect(() => createBrowserTransport(options)).toThrow(/token/i);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("gh browser transport", () => {
  it("rejects a missing token before any fetch", () => {
    const fetchFn = vi.fn();
    const options = browserOptions("?foo=bar", fetchFn);
    expect(() => createBrowserTransport(options)).toThrow(/token/i);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("rejects an invalid token before any fetch", () => {
    const fetchFn = vi.fn();
    for (const search of ["?token=abc", `?token=${VALID_TOKEN}=`, "?token=%3Cscript%3E"]) {
      const options = browserOptions(search, fetchFn);
      expect(() => createBrowserTransport(options)).toThrow(/token/i);
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("strips the token from the visible URL, preserving other URL state", () => {
    const fetchFn = vi.fn();
    const history: BrowserHistoryLike = { replaceState: vi.fn() };
    const location: BrowserLocationLike = { search: `?token=${VALID_TOKEN}&foo=bar`, pathname: "/inbox", hash: "#frag" };
    createBrowserTransport({ location, history, fetchFn });
    expect(history.replaceState).toHaveBeenCalledWith(null, "", "/inbox?foo=bar#frag");

    const bareHistory: BrowserHistoryLike = { replaceState: vi.fn() };
    createBrowserTransport({ location: fakeLocation(`?token=${VALID_TOKEN}`), history: bareHistory, fetchFn });
    expect(bareHistory.replaceState).toHaveBeenCalledWith(null, "", "/inbox");
  });

  it("posts the exact invoke contract and returns the result", async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ ok: true, result: { prs: [] } }));
    const transport = createBrowserTransport(browserOptions(`?token=${VALID_TOKEN}`, fetchFn));

    const queries: Array<[string, string, string]> = [["mine", "Mine", "author:@me"]];
    const result = await transport.invoke<{ prs: unknown[] }>("search_prs", { queries, forceRefresh: true });

    expect(result).toEqual({ prs: [] });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = requestArgs(fetchFn);
    expect(url).toBe(`/api/v1/invoke?token=${VALID_TOKEN}`);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(String(init.body))).toEqual({
      command: "search_prs",
      args: { queries, forceRefresh: true },
    });
  });

  it("sends an empty args object when the command has no arguments", async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ ok: true, result: null }));
    const transport = createBrowserTransport(browserOptions(`?token=${VALID_TOKEN}`, fetchFn));

    await transport.invoke("load_review_config");

    const [, init] = requestArgs(fetchFn);
    expect(JSON.parse(String(init.body))).toEqual({ command: "load_review_config", args: {} });
  });

  it("fetches the version endpoint for getVersion", async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ ok: true, result: "0.1.0-beta.0" }));
    const transport = createBrowserTransport(browserOptions(`?token=${VALID_TOKEN}`, fetchFn));

    await expect(transport.getVersion()).resolves.toBe("0.1.0-beta.0");
    const [url, init] = requestArgs(fetchFn);
    expect(url).toBe(`/api/v1/version?token=${VALID_TOKEN}`);
    expect(init.method).toBe("GET");
  });

  it("rejects with the server error string on a command failure", async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ ok: false, error: "Unknown command 'nope'" }, 400));
    const transport = createBrowserTransport(browserOptions(`?token=${VALID_TOKEN}`, fetchFn));

    await expect(transport.invoke("nope")).rejects.toBe("Unknown command 'nope'");
  });

  it("rejects with the server error string on an HTTP error envelope", async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ ok: false, error: "invalid token" }, 401));
    const transport = createBrowserTransport(browserOptions(`?token=${VALID_TOKEN}`, fetchFn));

    await expect(transport.getVersion()).rejects.toBe("invalid token");
  });

  it("accepts canonical tokens at transport creation with no fetch", () => {
    const fetchFn = vi.fn();
    expect(() => createBrowserTransport(browserOptions(`?token=${VALID_TOKEN}`, fetchFn))).not.toThrow();
    expect(() =>
      createBrowserTransport(browserOptions("?token=AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA", fetchFn)),
    ).not.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("rejects non-boolean ok values as an invalid response", async () => {
    for (const payload of [{ ok: "true", result: 1 }, { ok: 1 }, { ok: null, result: 1 }]) {
      const fetchFn = vi.fn(async () => jsonResponse(payload));
      const transport = createBrowserTransport(browserOptions(`?token=${VALID_TOKEN}`, fetchFn));
      await expect(transport.invoke("load_review_config")).rejects.toThrow(/invalid response/i);
    }
  });

  it("rejects a success envelope missing the result property", async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ ok: true }));
    const transport = createBrowserTransport(browserOptions(`?token=${VALID_TOKEN}`, fetchFn));
    await expect(transport.invoke("load_review_config")).rejects.toThrow(/invalid response/i);
  });

  it("resolves valid falsy and null results", async () => {
    for (const result of [false, 0, null, ""]) {
      const fetchFn = vi.fn(async () => jsonResponse({ ok: true, result }));
      const transport = createBrowserTransport(browserOptions(`?token=${VALID_TOKEN}`, fetchFn));
      await expect(transport.invoke("load_review_config")).resolves.toBe(result);
    }
  });

  it("rejects malformed error envelopes as an invalid response", async () => {
    for (const payload of [{ ok: false }, { ok: false, error: 500 }, { ok: false, error: null }]) {
      const fetchFn = vi.fn(async () => jsonResponse(payload, 400));
      const transport = createBrowserTransport(browserOptions(`?token=${VALID_TOKEN}`, fetchFn));
      await expect(transport.invoke("nope")).rejects.toThrow(/invalid response/i);
    }
  });

  it("rejects cleanly on a malformed response body", async () => {
    const notJson = vi.fn(async () => new Response("this is not json", { status: 200 }));
    const transport = createBrowserTransport(browserOptions(`?token=${VALID_TOKEN}`, notJson));
    await expect(transport.invoke("load_review_config")).rejects.toThrow(/invalid response/i);

    const notEnvelope = vi.fn(async () => jsonResponse({ unexpected: true }));
    const transport2 = createBrowserTransport(browserOptions(`?token=${VALID_TOKEN}`, notEnvelope));
    await expect(transport2.invoke("load_review_config")).rejects.toThrow(/invalid response/i);
  });

  it("rejects with the HTTP status when the server error cannot be read", async () => {
    const fetchFn = vi.fn(async () => new Response("Unauthorized", { status: 401 }));
    const transport = createBrowserTransport(browserOptions(`?token=${VALID_TOKEN}`, fetchFn));

    await expect(transport.invoke("load_review_config")).rejects.toThrow(/HTTP 401/);
  });

  it("rejects when the server cannot be reached", async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const transport = createBrowserTransport(browserOptions(`?token=${VALID_TOKEN}`, fetchFn));

    await expect(transport.invoke("load_review_config")).rejects.toThrow(/could not reach/i);
  });
});
