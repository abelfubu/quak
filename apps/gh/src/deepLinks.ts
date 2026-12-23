export interface GhDeepLink { repo: string; number: number; }

export function createGhDeepLink(repo: string, number: number) {
  const url = new URL("quak://gh/open");
  url.searchParams.set("repo", repo);
  url.searchParams.set("number", String(number));
  return url.toString();
}

export function parseGhDeepLink(raw: string): GhDeepLink {
  if (raw.length > 4096) throw new Error("Deep link is too long");
  const url = new URL(raw);
  if (url.protocol !== "quak:" || url.hostname !== "gh" || url.pathname !== "/open" || url.hash) {
    throw new Error("Expected quak://gh/open");
  }
  for (const key of url.searchParams.keys()) if (key !== "repo" && key !== "number") throw new Error(`Unsupported parameter: ${key}`);
  const repos = url.searchParams.getAll("repo");
  const numbers = url.searchParams.getAll("number");
  if (repos.length !== 1 || numbers.length !== 1) throw new Error("One repository and PR number are required");
  const repo = repos[0]!.trim();
  const number = Number(numbers[0]);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !Number.isSafeInteger(number) || number < 1) throw new Error("Invalid repository or PR number");
  return { repo, number };
}

/**
 * Reads an optional pull-request selection from browser query parameters
 * (`?repo=…&number=…`, as added by the quak CLI for `quak gh owner/repo#N`
 * in Rex). Returns null when neither parameter is present so a plain browser
 * URL keeps its default selection; malformed values throw like deep links.
 */
export function parseGhBrowserSelection(search: string): GhDeepLink | null {
  const params = new URLSearchParams(search);
  if (!params.has("repo") && !params.has("number")) return null;
  const repo = params.get("repo")?.trim() ?? "";
  const number = Number(params.get("number"));
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !Number.isSafeInteger(number) || number < 1) {
    throw new Error("Invalid repository or PR number");
  }
  return { repo, number };
}
