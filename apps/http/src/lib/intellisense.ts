import type * as Monaco from "monaco-editor";
import type { MonacoConfigureContext } from "@quak/editor";
import { parseHttp } from "./http";

export const HTTP_METHOD_DOCS: Record<string, string> = {
  GET: "Retrieve a resource. Usually has no request body.",
  POST: "Create a resource or submit an operation.",
  PUT: "Replace a resource at the request URL.",
  PATCH: "Apply a partial update to a resource.",
  DELETE: "Delete the resource at the request URL.",
  HEAD: "Retrieve response headers without a response body.",
  OPTIONS: "Describe the communication options for a resource.",
};

export const HTTP_HEADER_DOCS: Record<string, string> = {
  "Content-Type": "Media type of the request body, such as application/json.",
  Accept: "Media types the client can process in the response.",
  Authorization: "Credentials for the request, such as Bearer {{token}}.",
  "User-Agent": "Identifies the client making the request.",
  "Cache-Control": "Directives for request and response caching.",
  "If-None-Match": "Makes a request conditional on an entity tag.",
};

export interface HttpMarker {
  line: number;
  column: number;
  endColumn: number;
  message: string;
  severity: "error" | "warning";
}

export function httpDiagnostics(content: string, variables: Record<string, string>): HttpMarker[] {
  const markers: HttpMarker[] = [];
  try { parseHttp(content); }
  catch (cause) {
    markers.push({ line: 1, column: 1, endColumn: 2, message: cause instanceof Error ? cause.message : String(cause), severity: "error" });
  }
  const pattern = /\{\{\s*([^{}\s]+)\s*\}\}/g;
  for (const [index, line] of content.split("\n").entries()) {
    for (const match of line.matchAll(pattern)) {
      if (!(match[1] in variables)) markers.push({ line: index + 1, column: (match.index ?? 0) + 1, endColumn: (match.index ?? 0) + match[0].length + 1, message: `Unknown environment variable: ${match[1]}`, severity: "warning" });
    }
  }
  return markers;
}

export function configureHttpIntellisense(
  monaco: MonacoConfigureContext["monaco"],
  editor: Monaco.editor.IStandaloneCodeEditor,
  getVariables: () => Record<string, string>,
) {
  const model = editor.getModel();
  if (!model) return { dispose() {}, refresh() {} };
  const refresh = () => {
    monaco.editor.setModelMarkers(model, "quak-http", httpDiagnostics(model.getValue(), getVariables()).map((marker) => ({
      startLineNumber: marker.line,
      startColumn: marker.column,
      endLineNumber: marker.line,
      endColumn: marker.endColumn,
      message: marker.message,
      severity: marker.severity === "error" ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
    })));
  };
  const completion = monaco.languages.registerCompletionItemProvider("http", {
    triggerCharacters: ["{", " ", "-"],
    provideCompletionItems(model, position) {
      const line = model.getLineContent(position.lineNumber);
      const before = line.slice(0, position.column - 1);
      const word = model.getWordUntilPosition(position);
      const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);
      const variableMatch = before.match(/\{\{\s*([^{}\s]*)$/);
      if (variableMatch) {
        const startColumn = position.column - variableMatch[0].length;
        return { suggestions: Object.keys(getVariables()).map((name) => ({
          label: `{{${name}}}`,
          kind: monaco.languages.CompletionItemKind.Variable,
          insertText: `{{${name}}}`,
          range: new monaco.Range(position.lineNumber, startColumn, position.lineNumber, position.column),
          detail: "Environment variable",
        })) };
      }
      if (/^[A-Za-z-]*$/.test(before)) {
        return { suggestions: [
          ...Object.entries(HTTP_METHOD_DOCS).map(([label, documentation]) => ({ label, kind: monaco.languages.CompletionItemKind.Method, insertText: label, range, documentation })),
          ...Object.entries(HTTP_HEADER_DOCS).map(([label, documentation]) => ({ label, kind: monaco.languages.CompletionItemKind.Property, insertText: `${label}: `, range, documentation })),
        ] };
      }
      return { suggestions: [] };
    },
  });
  const hover = monaco.languages.registerHoverProvider("http", {
    provideHover(model, position) {
      const word = model.getWordAtPosition(position)?.word;
      if (!word) return null;
      const method = HTTP_METHOD_DOCS[word.toUpperCase()];
      const header = Object.entries(HTTP_HEADER_DOCS).find(([name]) => name.toLowerCase() === word.toLowerCase());
      const documentation = method ?? header?.[1];
      return documentation ? { contents: [{ value: `**${word}**\n\n${documentation}` }] } : null;
    },
  });
  const change = model.onDidChangeContent(refresh);
  refresh();
  return { refresh, dispose() { completion.dispose(); hover.dispose(); change.dispose(); monaco.editor.setModelMarkers(model, "quak-http", []); } };
}
