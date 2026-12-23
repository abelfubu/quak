import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { getVersion as tauriGetVersion } from "@tauri-apps/api/app";

/**
 * Command transport shared by the GH app entry points.
 *
 * Native Tauri builds (and the Playwright mock that installs
 * `window.__TAURI_INTERNALS__`) keep using the real `@tauri-apps` invoke and
 * getVersion. In a normal browser the same interface posts to the loopback
 * server's authenticated `/api/v1` endpoints with the per-run URL token.
 */
export interface GhTransport {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  getVersion(): Promise<string>;
}

/** Minimal `window.location` subset the browser transport depends on. */
export interface BrowserLocationLike {
  search: string;
  pathname: string;
  hash: string;
}

/** Minimal `history` subset the browser transport depends on. */
export interface BrowserHistoryLike {
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
}

export interface BrowserTransportOptions {
  location?: BrowserLocationLike;
  history?: BrowserHistoryLike;
  fetchFn?: typeof fetch;
  /** API base path; the loopback server serves `/api/v1`. */
  apiBase?: string;
}

export function isTauriRuntime(target: unknown): boolean {
  return typeof target === "object" && target !== null && "__TAURI_INTERNALS__" in target;
}

/** Encodes bytes as canonical unpadded URL-safe base64. */
function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Validates the per-run token emitted by the loopback server: 32 random bytes
 * encoded as 43 URL-safe base64 characters without padding. The decoded bytes
 * are re-encoded and must match exactly, so noncanonical encodings with
 * nonzero unused trailing bits are rejected even though `atob` ignores them.
 */
export function isValidGhToken(token: string): boolean {
  if (!/^[A-Za-z0-9-_]{43}$/.test(token)) return false;
  try {
    const bytes = Uint8Array.from(atob(token.replace(/-/g, "+").replace(/_/g, "/")), (char) =>
      char.charCodeAt(0),
    );
    return bytes.length === 32 && toBase64Url(bytes) === token;
  } catch {
    return false;
  }
}

/** Native transport backed by the real Tauri APIs. */
export function createTauriTransport(): GhTransport {
  return { invoke: tauriInvoke, getVersion: tauriGetVersion };
}

interface ApiEnvelope {
  ok: boolean;
  result?: unknown;
  error?: unknown;
}

/**
 * Strict envelope check: `ok` must be a boolean, a success envelope must
 * contain a `result` property (JSON cannot encode `undefined`, so a missing
 * result is malformed), and an error envelope must carry the server error as
 * a String. Anything else takes the invalid-response error path.
 */
function isApiEnvelope(payload: unknown): payload is ApiEnvelope {
  if (typeof payload !== "object" || payload === null || !("ok" in payload)) return false;
  const envelope = payload as Record<string, unknown>;
  if (typeof envelope.ok !== "boolean") return false;
  if (envelope.ok) return "result" in envelope;
  return typeof envelope.error === "string";
}

/**
 * Browser transport for the loopback server. Reads the `?token=` parameter,
 * validates it, and removes it from the visible URL immediately; the token is
 * only sent as the API query parameter and is never persisted or exposed in
 * app state.
 */
export function createBrowserTransport(options: BrowserTransportOptions = {}): GhTransport {
  const location = options.location ?? globalThis.window.location;
  const history = options.history ?? globalThis.window.history;
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const apiBase = options.apiBase ?? "/api/v1";

  const rawToken = new URLSearchParams(location.search).get("token");
  if (!rawToken) {
    throw new Error("Browser mode requires a ?token= URL parameter issued by the quak gh server.");
  }
  if (!isValidGhToken(rawToken)) {
    throw new Error("Invalid quak gh browser token: expected the 43-character URL-safe base64 token from the server.");
  }
  const token: string = rawToken;
  const params = new URLSearchParams(location.search);
  params.delete("token");
  const query = params.toString();
  history.replaceState(null, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);

  async function request<T>(path: string, init: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await fetchFn(`${apiBase}${path}?token=${encodeURIComponent(token)}`, init);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      throw new Error(`Could not reach the quak gh server: ${detail}`);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new Error(`The quak gh server returned an invalid response (HTTP ${response.status}).`);
    }
    if (!isApiEnvelope(payload)) {
      throw new Error(`The quak gh server returned an invalid response (HTTP ${response.status}).`);
    }
    if (!payload.ok) {
      // Match Tauri invoke, which rejects with the plain error message.
      throw String(payload.error);
    }
    if (!response.ok) {
      throw new Error(`The quak gh server request failed (HTTP ${response.status}).`);
    }
    return payload.result as T;
  }

  return {
    invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      return request<T>("/invoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command, args: args ?? {} }),
      });
    },
    getVersion(): Promise<string> {
      return request<string>("/version", { method: "GET" });
    },
  };
}

/** Picks the transport for the current runtime. */
export function createGhTransport(target: unknown = globalThis.window): GhTransport {
  return isTauriRuntime(target) ? createTauriTransport() : createBrowserTransport();
}

let sharedTransport: GhTransport | undefined;

/**
 * Shared app-wide transport, created lazily on first use so importing this
 * module has no runtime side effects (token capture, URL rewriting, or Tauri
 * detection all happen on first call).
 */
export function getGhTransport(): GhTransport {
  return (sharedTransport ??= createGhTransport());
}
