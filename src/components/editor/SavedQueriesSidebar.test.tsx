// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SavedQueriesSidebar } from "./SavedQueriesSidebar";
import { QueriesProvider } from "../../stores/queries";
import { WorkspaceProvider } from "../../stores/workspace";
import { ConnectionsProvider } from "../../stores/connections";
import { ExplorerProvider } from "../../stores/explorer";
import { KeybindProvider } from "../../lib/keybinds/manager";
import { CommandProvider } from "../../lib/commands/registry";
import { PreferencesProvider } from "../../stores/preferences";
import { HistoryProvider } from "../../stores/history";

const STORAGE_KEY = "quak-db.saved-queries.v1";

beforeEach(() => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify([
    { id: "saved-1", name: "users.sql", sql: "SELECT * FROM users", updatedAt: 1 },
  ]));
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("saved queries", () => {
  it("deletes a saved query after confirmation and persists the deletion", async () => {
    render(() => (
      <CommandProvider>
      <PreferencesProvider>
      <KeybindProvider>
        <WorkspaceProvider>
        <ConnectionsProvider>
          <ExplorerProvider>
            <QueriesProvider>
              <HistoryProvider>
                <SavedQueriesSidebar />
              </HistoryProvider>
            </QueriesProvider>
          </ExplorerProvider>
        </ConnectionsProvider>
        </WorkspaceProvider>
      </KeybindProvider>
      </PreferencesProvider>
      </CommandProvider>
    ));

    fireEvent.click(screen.getByRole("button", { name: "Delete users.sql" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByText("users.sql")).toBeNull());
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")).toEqual([]);
  });
});
