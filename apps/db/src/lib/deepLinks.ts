export interface DbDeepLink {
  connectionId: string;
  savedQueryId?: string;
}

export const DB_DEEP_LINK_EVENT = "quak:deep-link";

/** Build the stable agent-to-GUI handoff URL. */
export function createDbDeepLink(target: DbDeepLink): string {
  const url = new URL("quak://db/open");
  url.searchParams.set("connection", target.connectionId);
  if (target.savedQueryId) url.searchParams.set("query", target.savedQueryId);
  return url.toString();
}

/**
 * Parse only the explicit quak://db/open contract.
 *
 * SQL text, credentials, and execution flags are deliberately not accepted.
 * Saved SQL is looked up locally by ID and opened without execution.
 */
export function parseDbDeepLink(raw: string): DbDeepLink {
  if (raw.length > 4096) throw new Error("Deep link is too long");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Invalid quak db deep link");
  }
  if (url.protocol !== "quak:" || url.hostname !== "db" || url.pathname !== "/open") {
    throw new Error("Expected quak://db/open");
  }
  if (url.hash) throw new Error("Deep link fragments are not supported");
  for (const key of url.searchParams.keys()) {
    if (key !== "connection" && key !== "query") {
      throw new Error(`Unsupported deep link parameter: ${key}`);
    }
  }
  const connections = url.searchParams.getAll("connection");
  const queries = url.searchParams.getAll("query");
  if (connections.length === 0) throw new Error("A valid connection is required");
  if (connections.length !== 1 || queries.length > 1) {
    throw new Error("Deep link parameters must not be repeated");
  }
  const connectionId = connections[0]?.trim();
  const savedQueryId = queries[0]?.trim() || undefined;
  if (!connectionId || connectionId.length > 256 || (savedQueryId?.length ?? 0) > 256) {
    throw new Error("A valid connection and optional saved query ID are required");
  }
  return { connectionId, savedQueryId };
}
