export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";
export interface HttpRequest { method: HttpMethod; url: string; headers: Record<string, string>; body: string; }
export interface HttpResponse { status: number; statusText: string; headers: Record<string, string>; body: string; elapsedMs: number; }
export interface HttpTab { id: string; path: string; content: string; savedContent: string; response?: HttpResponse; error?: string; }
export const METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

export function parseHttp(source: string, variables: Record<string, string> = {}): HttpRequest {
  const lines = source.replaceAll("\r\n", "\n").split("\n");
  const namedVariables: Record<string, string> = {};
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/^\s*(?:\/\/|#)\s*@name\s+([\w.-]+)\s*=\s*(.*?)\s*$/i);
    if (match) { namedVariables[match[1]] = match[2]; lines[index] = ""; }
  }
  const resolvedVariables = { ...variables };
  for (const [name, value] of Object.entries(namedVariables)) resolvedVariables[name] = substitute(value, resolvedVariables);
  const start = lines.findIndex((line) => line.trim() && !line.trimStart().startsWith("#") && !line.trimStart().startsWith("//"));
  if (start < 0) throw new Error("Add an HTTP request line, for example: GET https://api.example.com/health");
  const requestLine = lines[start].trim().split(/\s+/);
  const method = requestLine[0].toUpperCase() as HttpMethod;
  if (!METHODS.includes(method)) throw new Error(`Unsupported HTTP method: ${requestLine[0]}`);
  const url = substitute(requestLine.slice(1).join(" "), resolvedVariables);
  if (!url) throw new Error("The request URL is missing");
  const headers: Record<string, string> = {};
  let bodyStart = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.trim()) { bodyStart = index + 1; break; }
    if (line.startsWith("#") || line.startsWith("//")) continue;
    const separator = line.indexOf(":");
    if (separator > 0) headers[line.slice(0, separator).trim()] = substitute(line.slice(separator + 1).trim(), resolvedVariables);
  }
  const body = lines.slice(bodyStart).join("\n").trim();
  return { method, url, headers, body: substitute(body, resolvedVariables) };
}

export interface HttpRequestSegment {
  index: number;
  startLine: number;
  endLine: number;
  source: string;
  request: HttpRequest;
}

/** Split a REST Client document into independent ### requests. */
export function parseRequests(source: string, variables: Record<string, string> = {}): HttpRequestSegment[] {
  const lines = source.replaceAll("\r\n", "\n").split("\n");
  const ranges: Array<{ start: number; end: number }> = [];
  let start: number | null = null;
  for (let index = 0; index <= lines.length; index += 1) {
    if (index < lines.length && /^\s*###(?:\s|$)/.test(lines[index])) {
      if (start !== null) ranges.push({ start, end: index - 1 });
      start = null;
      continue;
    }
    if (index < lines.length && /^\s*(?:\/\/|#)/.test(lines[index]) && start === null) continue;
    if (index < lines.length && !lines[index].trim() && start === null) continue;
    if (index < lines.length && start === null) start = index;
    if (index === lines.length && start !== null) ranges.push({ start, end: index - 1 });
  }
  const segments = ranges.map((range, index) => {
    const requestLines = lines.slice(range.start, range.end + 1);
    let bodyStart = requestLines.length;
    let requestEnd = requestLines.length;
    for (let offset = 0; offset < requestLines.length; offset += 1) {
      if (!requestLines[offset].trim()) {
        requestEnd = offset;
        if (offset + 1 < requestLines.length) bodyStart = offset + 1;
        break;
      }
    }
    const request = parseHttp([...requestLines.slice(0, requestEnd), "", ...requestLines.slice(bodyStart)].join("\n"), variables);
    return { index, startLine: range.start + 1, endLine: range.end + 1, source: requestLines.join("\n"), request };
  });
  if (!segments.length) return [{ index: 0, startLine: 1, endLine: lines.length, source, request: parseHttp(source, variables) }];
  return segments;
}

export function requestAtLine(source: string, line: number, variables: Record<string, string> = {}): HttpRequest {
  const segments = parseRequests(source, variables);
  const segment = segments.find((item) => line >= item.startLine && line <= item.endLine) ?? segments.filter((item) => item.startLine <= line).at(-1) ?? segments[0];
  return segment.request;
}

export function substitute(value: string, variables: Record<string, string>) {
  const dotenvExpanded = value.replace(/\{\{\s*\$dotenv\s+([\w.-]+)\s*\}\}/g, (_, key: string) => variables[key] ?? `{{$dotenv ${key}}}`);
  return dotenvExpanded.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, key: string) => variables[key] ?? `{{${key}}}`);
}

export function parseDotEnv(source: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of source.replaceAll("\r\n", "\n").split("\n")) {
    const match = line.match(/^\s*(?:export\s+)?([\w.-]+)\s*=\s*(.*?)\s*$/);
    if (!match || line.trimStart().startsWith("#")) continue;
    let value = match[2];
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1).replace(/\\n/g, "\n").replace(/\\"/g, '"');
    else if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, "").trim();
    values[match[1]] = value;
  }
  return values;
}

export function prettyJson(body: string): string {
  try { return JSON.stringify(JSON.parse(body), null, 2); } catch { return body; }
}

export function responseIsJson(response?: HttpResponse) {
  return Boolean(response && (response.headers["content-type"]?.includes("json") || /^[\[{]/.test(response.body.trim())));
}
