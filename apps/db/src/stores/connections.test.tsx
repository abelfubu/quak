// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@solidjs/testing-library";
import { invoke } from "@tauri-apps/api/core";
import { ConnectionsProvider, useConnections } from "./connections";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const mockedInvoke = vi.mocked(invoke);
type Store = ReturnType<typeof useConnections>;

function mountStore() {
  let store!: Store;
  const view = render(() => (
    <ConnectionsProvider>{(() => { store = useConnections(); return ""; })()}</ConnectionsProvider>
  ));
  return { store, view };
}

describe("connection schema persistence", () => {
  beforeEach(() => {
    localStorage.clear();
    mockedInvoke.mockImplementation(async (command) => {
      if (command === "load_connection_config") return new Promise(() => {});
      if (command === "connect") return null;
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
  afterEach(cleanup);

  it("restores columns and key metadata without a backend", async () => {
    const first = mountStore();
    const config = { ...first.store.defaults, id: "persisted", name: "Persisted", password: "secret" };
    await first.store.connect(config);
    await first.store.loadTable("persisted", "public", "users");
    await Promise.resolve();

    const stored = JSON.parse(localStorage.getItem("quak-db.custom-connections.v1")!)[0];
    expect(stored.password).toBeUndefined();
    expect(stored.schema.schemas).toEqual(["public"]);
    expect(stored.schema.tables[0].name).toBe("users");
    expect(stored.schema.tableColumns["public.users"]).toEqual(["userId", "teamId"]);
    expect(stored.schema.columnMetadata["public.users"].userId.isPk).toBe(true);
    expect(stored.schema.columnMetadata["public.users"].teamId.isFk).toBe(true);

    first.view.unmount();
    mockedInvoke.mockClear();
    const second = mountStore();
    const restored = second.store.find("persisted")!;
    expect(restored.tables?.[0].name).toBe("users");
    expect(restored.columns?.tableColumns["public.users"]).toEqual(["userId", "teamId"]);
    expect(restored.columns?.tables["public.users"][0].isPk).toBe(true);
    expect(restored.columns?.tables["public.users"][1].isFk).toBe(true);
    expect(mockedInvoke).not.toHaveBeenCalledWith("list_columns", expect.anything());
    expect(mockedInvoke).not.toHaveBeenCalledWith("list_tables", expect.anything());
  });

  it("does not cache a failed first column load", async () => {
    let failColumns = true;
    mockedInvoke.mockImplementation(async (command) => {
      if (command === "load_connection_config") return new Promise(() => {});
      if (command === "connect" || command === "list_tables") return command === "list_tables"
        ? [{ schema: "public", name: "users", kind: "table", columnCount: 2, rowEstimate: 1, totalBytes: 8192 }]
        : null;
      if (command === "list_columns" && failColumns) {
        failColumns = false;
        throw new Error("columns unavailable");
      }
      return null;
    });
    const { store } = mountStore();
    await store.connect({ ...store.defaults, id: "failed", name: "Failed", password: "secret" });
    await expect(store.loadTable("failed", "public", "users")).rejects.toThrow("columns unavailable");
    await Promise.resolve();
    const stored = JSON.parse(localStorage.getItem("quak-db.custom-connections.v1")!)[0];
    expect(stored.schema.tableColumns).toEqual({});
    expect(stored.schema.columnMetadata).toEqual({});
    expect(stored.password).toBeUndefined();

    await store.loadTable("failed", "public", "users");
    const recovered = JSON.parse(localStorage.getItem("quak-db.custom-connections.v1")!)[0];
    expect(recovered.schema.tableColumns["public.users"]).toEqual(["userId", "teamId"]);
    expect(recovered.schema.columnMetadata["public.users"].userId.isPk).toBe(true);
  });
});
