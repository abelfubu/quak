import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { prettyJson, requestAtLine, type HttpRequest, type HttpResponse } from "./http";
import { isTauri } from "@tauri-apps/api/core";

export async function executeRequest(source: string, variables: Record<string, string> = {}, cursorLine = 1): Promise<HttpResponse> {
  const request = requestAtLine(source, cursorLine, variables);
  const started = performance.now();
  const fetcher = isTauri() ? tauriFetch : globalThis.fetch;
  const response = await fetcher(request.url, {
    method: request.method,
    headers: request.headers,
    body: request.body && !["GET", "HEAD"].includes(request.method) ? request.body : undefined,
  });
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
  const body = await response.text();
  return { status: response.status, statusText: response.statusText, headers, body: responseIsJsonBody(headers, body) ? prettyJson(body) : body, elapsedMs: Math.round(performance.now() - started) };
}

function responseIsJsonBody(headers: Record<string, string>, body: string) {
  return headers["content-type"]?.includes("json") || /^[\[{]/.test(body.trim());
}

export type { HttpRequest };
