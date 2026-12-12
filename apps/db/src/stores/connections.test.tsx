// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@solidjs/testing-library";
import { invoke } from "@tauri-apps/api/core";
import { ConnectionsProvider, SCHEMA_CACHE_KEY, useConnections, type ConnectionConfig } from "./connections";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const mockedInvoke = vi.mocked(invoke);
type Store = ReturnType<typeof useConnections>;

const base: ConnectionConfig = {
  id: "persisted", name: "Persisted", engine: "postgres", host: "localhost", port: 5432,
  database: "postgres", username: "postgres", password: "", sslMode: "disable", readOnly: false,
};
let backendConnections: ConnectionConfig[];

async function mountStore() {
  let store!: Store;
  const view = render(() => (
    <ConnectionsProvider>{(() => { store = useConnections(); return ""; })()}</ConnectionsProvider>
  ));
  await Promise.resolve();
  await Promise.resolve();
  return { store, view };
}

beforeEach(() => {
  localStorage.clear();
  backendConnections = [{ ...base }];
  mockedInvoke.mockImplementation(async (command, args) => {
    if (command === "load_connection_config") return { path: "/tmp/quak/db.yml", connections: backendConnections };
    if (command === "save_connection") {
      const config = (args as { config: ConnectionConfig }).config;
      const index = backendConnections.findIndex((item) => item.id === config.id);
      if (index < 0) backendConnections.push(config);
      else backendConnections[index] = config;
      return { path: "/tmp/quak/db.yml", connections: backendConnections };
    }
    if (command === "list_tables") {
      return [{ schema: "public", name: "users", kind: "table", columnCount: 2, rowEstimate: 1, totalBytes: 8192 }];
    }
    if (command === "list_columns") {
      return [
        { name: "userId", dataType: "int8", nullable: false, default: null, isPk: true, isFk: false },
        { name: "teamId", dataType: "int8", nullable: true, default: null, isPk: false, isFk: true },
      ];
    }
    return null;
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("YAML connections and schema cache", () => {
  it("restores schema and column metadata by stable connection ID", async () => {
    const first = await mountStore();
    await first.store.connect({ ...base, password: "secret" });
    await first.store.loadTable(base.id, "public", "users");

    const stored = JSON.parse(localStorage.getItem(SCHEMA_CACHE_KEY)!)[0];
    expect(stored).toEqual({
      id: base.id,
      schema: expect.objectContaining({ schemas: ["public"] }),
    });
    expect(stored.password).toBeUndefined();
    expect(stored.name).toBeUndefined();
    expect(stored.schema.tableColumns["public.users"]).toEqual(["userId", "teamId"]);
    expect(stored.schema.columnMetadata["public.users"].userId.isPk).toBe(true);

    first.view.unmount();
    mockedInvoke.mockClear();
    const second = await mountStore();
    const restored = second.store.find(base.id)!;
    expect(restored.tables?.[0].name).toBe("users");
    expect(restored.columns?.tableColumns["public.users"]).toEqual(["userId", "teamId"]);
    expect(restored.columns?.tables["public.users"][1].isFk).toBe(true);
    expect(mockedInvoke).not.toHaveBeenCalledWith("list_columns", expect.anything());
    expect(mockedInvoke).not.toHaveBeenCalledWith("list_tables", expect.anything());
  });

  it("does not cache a failed column load and supports retry", async () => {
    mockedInvoke.mockImplementation(async (command) => {
      if (command === "load_connection_config") return { path: "/tmp/quak/db.yml", connections: [base] };
      if (command === "list_columns") throw new Error("columns unavailable");
      return null;
    });
    const { store } = await mountStore();
    await store.connect(base);
    await expect(store.loadTable(base.id, "public", "users")).rejects.toThrow("columns unavailable");
    const stored = JSON.parse(localStorage.getItem(SCHEMA_CACHE_KEY)!)[0];
    expect(stored.schema.tableColumns).toEqual({});

    mockedInvoke.mockImplementation(async (command) => {
      if (command === "list_columns") return [{ name: "userId", dataType: "int8", nullable: false, default: null, isPk: true, isFk: false }];
      return null;
    });
    await store.loadTable(base.id, "public", "users");
    expect(store.getCachedColumns(base.id, "public", "users")?.[0].isPk).toBe(true);
  });

  it("does not save on reconnect and preserves a session password on reload", async () => {
    const { store } = await mountStore();
    await store.connect({ ...store.find(base.id)!.config, password: "session-secret" });
    expect(mockedInvoke).not.toHaveBeenCalledWith("save_connection", expect.anything());
    await store.loadConfig();
    expect(store.find(base.id)!.config.password).toBe("session-secret");
  });

  it("persists literal passwords only in the YAML backend response", async () => {
    const { store } = await mountStore();
    await store.save({ ...base, password: "config-secret" });
    expect(backendConnections[0].password).toBe("config-secret");
    expect(store.find(base.id)!.config.password).toBe("config-secret");
    const cached = localStorage.getItem(SCHEMA_CACHE_KEY);
    expect(cached).not.toContain("config-secret");
    expect(cached).not.toContain("password");
  });

  it("does not import legacy localStorage connections", async () => {
    localStorage.setItem("quak-db.custom-connections.v1", JSON.stringify([{ ...base, id: "legacy-ui", password: "old" }]));
    backendConnections = [];
    const { store } = await mountStore();
    expect(store.state.connections).toEqual([]);
  });
});
