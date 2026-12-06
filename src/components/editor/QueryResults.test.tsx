// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from "@solidjs/testing-library";
import { onMount } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryResults } from "./QueryResults";
import { CommandProvider, useCommands, useRegisterCommands, type CommandRegistry } from "../../lib/commands/registry";
import { KeybindProvider, useKeybinds } from "../../lib/keybinds/manager";
import { PreferencesProvider } from "../../stores/preferences";
import { WorkspaceProvider, useWorkspace, type Workspace } from "../../stores/workspace";

let ws: Workspace;
let registry: CommandRegistry;
let keys: ReturnType<typeof useKeybinds>;
let focusResults: () => void;
const back = vi.fn();

function Harness() {
  ws = useWorkspace();
  registry = useCommands();
  keys = useKeybinds();
  onMount(() => focusResults());
  useRegisterCommands({
    id: "test.focus-editor",
    title: "Focus editor",
    group: "Focus",
    keys: "Cmd+1",
    modes: ["normal", "insert", "visual"],
    run: () => ws.requestFocus("editor"),
  });
  return (
    <QueryResults
      result={{ columns: [{ name: "id", dataType: "int8" }], rows: [[1]], durationMs: 1, truncated: false, rowCount: 1 }}
      loading={false}
      error=""
      onActive={() => {}}
      onBack={back}
      ref={(handle) => { focusResults = handle.focus; }}
    />
  );
}

beforeEach(() => {
  back.mockClear();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe("query result focus navigation", () => {
  it("returns to the editor with Escape and Cmd+1", async () => {
    render(() => (
      <CommandProvider>
        <PreferencesProvider>
        <KeybindProvider>
          <WorkspaceProvider><Harness /></WorkspaceProvider>
        </KeybindProvider>
        </PreferencesProvider>
      </CommandProvider>
    ));
    await waitFor(() => expect(keys.scope()).toBe("query-results"));
    await waitFor(() => expect(registry.get("test.focus-editor")).toBeDefined());

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(back).toHaveBeenCalledTimes(1));

    focusResults();
    const notPrevented = fireEvent.keyDown(document.activeElement!, { key: "1", metaKey: true });
    expect(notPrevented).toBe(false);
    await waitFor(() => expect(ws.state.focusRequest.id).toBe(2));
    await waitFor(() => expect(back).toHaveBeenCalledTimes(2));
  });
});
