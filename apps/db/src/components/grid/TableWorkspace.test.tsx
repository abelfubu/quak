// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onMount } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { CommandProvider } from "../../lib/commands/registry";
import { KeybindProvider } from "../../lib/keybinds/manager";
import { PreferencesProvider } from "../../stores/preferences";
import { WorkspaceProvider, useWorkspace } from "../../stores/workspace";
import { EditsProvider } from "../../stores/edits";
import { ConnectionsProvider } from "../../stores/connections";
import { EditorArea } from "../shell/EditorArea";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const result = {
  columns: [
    { name: "id", dataType: "int8" },
    { name: "name", dataType: "text" },
  ],
  rows: [
    ["9007199254740993", "alice"],
    ["2", "bob"],
  ],
  rowCount: 2,
  durationMs: 1,
  truncated: false,
};

function Harness() {
  const ws = useWorkspace();
  onMount(() =>
    ws.openTab("table", "users", { connId: "local", schema: "public", table: "users" }),
  );
  return <EditorArea />;
}

function renderWorkspace() {
  return render(() => (
    <CommandProvider>
      <PreferencesProvider>
      <KeybindProvider>
        <WorkspaceProvider>
          <ConnectionsProvider>
            <EditsProvider>
              <Harness />
            </EditsProvider>
          </ConnectionsProvider>
        </WorkspaceProvider>
      </KeybindProvider>
      </PreferencesProvider>
    </CommandProvider>
  ));
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("alert", vi.fn());
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "load_connection_config") return { path: "test-config.yml", connections: [] };
    if (command === "run_query") return result;
    if (command === "list_columns") {
      return [
        { name: "id", dataType: "int8", nullable: false, default: "nextval('users_id_seq')", isPk: true, isFk: false },
        { name: "name", dataType: "text", nullable: true, default: null, isPk: false, isFk: false },
      ];
    }
    if (command === "apply_edits") return 1;
    throw new Error(`Unexpected command: ${command}`);
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("table editing workflow", () => {
  it("loads, cancels, stages, reviews and commits a real cell edit", async () => {
    renderWorkspace();
    const grid = await screen.findByRole("grid");
    await screen.findByText("alice");
    await waitFor(() => expect(grid.getAttribute("aria-readonly")).toBe("false"));
    expect(invoke).toHaveBeenCalledWith("run_query", {
      id: "local",
      sql: 'SELECT * FROM "public"."users"',
      limit: 250,
    });

    // Esc cancels without creating a pending edit. Move off the read-only PK.
    fireEvent.focusIn(grid);
    fireEvent.keyDown(grid, { key: "l" });
    fireEvent.keyDown(grid, { key: "i" });
    const cancelled = await screen.findByDisplayValue("alice");
    fireEvent.input(cancelled, { target: { value: "discard me" } });
    fireEvent.keyDown(cancelled, { key: "Escape" });
    expect(screen.queryByDisplayValue("discard me")).toBeNull();
    expect(screen.queryByRole("button", { name: /Review/ })).toBeNull();

    // Enter stages and returns to normal mode.
    fireEvent.keyDown(grid, { key: "i" });
    const editor = await screen.findByDisplayValue("alice");
    fireEvent.input(editor, { target: { value: "alice@example.com" } });
    fireEvent.keyDown(editor, { key: "Enter" });
    expect(screen.getByText("alice@example.com").closest("td")?.classList.contains("data-grid-cell-modified")).toBe(true);

    fireEvent.focusIn(grid);
    fireEvent.keyDown(grid, { key: "c" });
    await screen.findByRole("region", { name: "Pending edits review" });
    expect(screen.getByText("alice@example.com")).not.toBeNull();
    expect(document.querySelector(".edits-sql-body")?.textContent).toContain(
      'SET "name" = \'alice@example.com\'',
    );

    fireEvent.keyDown(screen.getByRole("region", { name: "Pending edits review" }), {
      key: "Enter",
    });
    await waitFor(() => expect(screen.getByText("0 changes")).not.toBeNull());
    expect(invoke).toHaveBeenCalledWith("apply_edits", {
      id: "local",
      inserts: [],
      deletions: [],
      edits: [
        {
          schema: "public",
          table: "users",
          pkColumn: "id",
          pkValue: "9007199254740993",
          column: "name",
          dataType: "text",
          value: "alice@example.com",
        },
      ],
    });
    expect(screen.getByRole("region", { name: "Pending edits review" })).not.toBeNull();
  });

  it("edits draft rows on tables without a primary key", async () => {
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "load_connection_config") return { path: "test-config.yml", connections: [] };
      if (command === "run_query") return { columns: [{ name: "name", dataType: "text" }], rows: [], rowCount: 0, durationMs: 1, truncated: false };
      if (command === "list_columns") return [{ name: "name", dataType: "text", nullable: true, default: null, isPk: false, isFk: false }];
      throw new Error(`Unexpected command: ${command}`);
    });
    renderWorkspace();
    await screen.findByText("No rows");
    fireEvent.click(screen.getByRole("button", { name: /Add row/ }));
    const grid = await screen.findByRole("grid");
    fireEvent.focusIn(grid);
    fireEvent.keyDown(grid, { key: "i" });
    const editor = await screen.findByRole("textbox", { name: "Edit name" });
    fireEvent.input(editor, { target: { value: "without key" } });
    fireEvent.keyDown(editor, { key: "Enter" });
    expect(screen.getByText("without key")).not.toBeNull();
  });

  it("copies the active row as TSV and JSON with yy and yj", async () => {
    renderWorkspace();
    const grid = await screen.findByRole("grid");
    await screen.findByText("alice");
    fireEvent.focusIn(grid);
    fireEvent.keyDown(grid, { key: "y" });
    fireEvent.keyDown(grid, { key: "y" });
    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith("9007199254740993\talice"),
    );
    fireEvent.keyDown(grid, { key: "y" });
    fireEvent.keyDown(grid, { key: "j" });
    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        JSON.stringify({ id: "9007199254740993", name: "alice" }, null, 2),
      ),
    );
  });

  it("stages editable added and duplicated rows and commits inserts", async () => {
    renderWorkspace();
    const grid = await screen.findByRole("grid");
    await screen.findByText("alice");
    await waitFor(() => expect(grid.getAttribute("aria-readonly")).toBe("false"));

    fireEvent.focusIn(grid);
    fireEvent.keyDown(grid, { key: "A", shiftKey: true });
    expect(screen.getAllByText("alice")).toHaveLength(2);
    expect(screen.getByText("DEFAULT")).not.toBeNull();
    fireEvent.keyDown(grid, { key: "i" });
    const duplicateEditor = await screen.findByDisplayValue("alice");
    fireEvent.input(duplicateEditor, { target: { value: "alice copy" } });
    fireEvent.keyDown(duplicateEditor, { key: "Enter" });

    fireEvent.keyDown(grid, { key: "a" });
    expect(screen.getAllByText("DEFAULT")).toHaveLength(2);
    expect(screen.getByText("2 pending changes")).not.toBeNull();
    fireEvent.keyDown(grid, { key: "c" });
    await screen.findByRole("region", { name: "Pending edits review" });
    expect(screen.getAllByText("ROW INSERT")).toHaveLength(2);
    expect(document.querySelector(".edits-sql-body")?.textContent).toContain("RETURNING *");
    expect(document.querySelector(".edits-sql-body")?.textContent).toContain("'alice copy'");

    fireEvent.click(screen.getByRole("button", { name: /Commit all/ }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("apply_edits", expect.objectContaining({
      inserts: [
        { schema: "public", table: "users", values: [{ column: "name", dataType: "text", value: "alice copy" }] },
        { schema: "public", table: "users", values: [{ column: "name", dataType: "text", value: null }] },
      ],
    })));
  });

  it("keeps staged edits when commit fails", async () => {
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "load_connection_config") return { path: "test-config.yml", connections: [] };
      if (command === "run_query") return result;
      if (command === "list_columns") {
        return [
          { name: "id", dataType: "int8", nullable: false, default: null, isPk: true, isFk: false },
        ];
      }
      if (command === "apply_edits") throw "database rejected the update";
      throw new Error(`Unexpected command: ${command}`);
    });
    renderWorkspace();
    const grid = await screen.findByRole("grid");
    await screen.findByText("alice");
    await waitFor(() => expect(grid.getAttribute("aria-readonly")).toBe("false"));
    fireEvent.focusIn(grid);
    fireEvent.keyDown(grid, { key: "l" });
    fireEvent.keyDown(grid, { key: "i" });
    const editor = await screen.findByDisplayValue("alice");
    fireEvent.input(editor, { target: { value: "changed" } });
    fireEvent.keyDown(editor, { key: "Enter" });
    fireEvent.focusIn(grid);
    fireEvent.keyDown(grid, { key: "c" });
    fireEvent.click(await screen.findByRole("button", { name: /Commit all/ }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("apply_edits", expect.objectContaining({ id: "local" })),
    );
    expect(screen.getByText("1 changes")).not.toBeNull();
    expect(screen.getByRole("region", { name: "Pending edits review" })).not.toBeNull();
  });
});
