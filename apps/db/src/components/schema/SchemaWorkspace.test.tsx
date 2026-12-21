// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onMount } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { CommandProvider } from "../../lib/commands/registry";
import { KeybindProvider } from "../../lib/keybinds/manager";
import { PreferencesProvider } from "../../stores/preferences";
import { WorkspaceProvider, useWorkspace } from "../../stores/workspace";
import { ConnectionsProvider } from "../../stores/connections";
import { EditorArea } from "../shell/EditorArea";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

function Harness() {
  const ws = useWorkspace();
  onMount(() => ws.openTab("schema", "users schema", { connId: "local", schema: "public", table: "users" }));
  return <EditorArea />;
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "load_connection_config") return { path: "test-config.yml", connections: [] };
    if (command === "describe_table") return {
      columns: [
        { name: "id", dataType: "int8", nullable: false, default: null, isPk: true, isFk: false },
        { name: "name", dataType: "text", nullable: true, default: null, isPk: false, isFk: false },
      ],
      indexes: [], constraints: [], ddl: "CREATE TABLE users (id int8);",
    };
    if (command === "list_columns") return [
      { name: "id", dataType: "int8", nullable: false, default: null, isPk: true, isFk: false },
      { name: "name", dataType: "text", nullable: true, default: null, isPk: false, isFk: false },
    ];
    if (command === "list_indexes" || command === "list_constraints") return [];
    if (command === "get_ddl") return "CREATE TABLE users (id int8);";
    throw new Error(`Unexpected command: ${command}`);
  });
});

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("schema navigation", () => {
  it("moves the active column and scrolls it into view with j and k", async () => {
    render(() => <CommandProvider><PreferencesProvider><KeybindProvider><WorkspaceProvider><ConnectionsProvider><Harness /></ConnectionsProvider></WorkspaceProvider></KeybindProvider></PreferencesProvider></CommandProvider>);
    const root = await screen.findByRole("region", { name: "public.users schema" });
    await screen.findByText("name");
    await waitFor(() => expect(document.activeElement).toBe(root));
    fireEvent.focusIn(root);
    fireEvent.keyDown(root, { key: "j" });
    await waitFor(() => expect(document.querySelectorAll(".schema-row-active")[0]?.textContent).toContain("name"));
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" }));
    fireEvent.keyDown(root, { key: "k" });
    await waitFor(() => expect(document.querySelectorAll(".schema-row-active")[0]?.textContent).toContain("id"));
  });
});
