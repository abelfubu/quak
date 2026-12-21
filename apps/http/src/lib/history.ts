import type { HttpRequest, HttpResponse } from "./http";

export interface HttpHistoryEntry {
  id: string;
  createdAt: number;
  path: string;
  request: HttpRequest;
  response: HttpResponse;
}

const STORAGE_PREFIX = "quak.http.history.v1:";
const LIMIT = 20;

export function historyStorageKey(project: string) {
  return `${STORAGE_PREFIX}${project}`;
}

export function trimHistory(entries: HttpHistoryEntry[]): HttpHistoryEntry[] {
  return entries.slice(0, LIMIT);
}

export function readHistory(project: string): HttpHistoryEntry[] {
  if (!project) return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(historyStorageKey(project)) ?? "[]");
    return Array.isArray(parsed) ? trimHistory(parsed) : [];
  } catch {
    return [];
  }
}

export function recordHistory(project: string, entry: HttpHistoryEntry): HttpHistoryEntry[] {
  const entries = trimHistory([entry, ...readHistory(project)]);
  try { localStorage.setItem(historyStorageKey(project), JSON.stringify(entries)); } catch { /* Storage can be unavailable or full. */ }
  return entries;
}
