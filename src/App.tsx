import { CommandProvider } from "./lib/commands/registry";
import { KeybindProvider } from "./lib/keybinds/manager";
import { WorkspaceProvider } from "./stores/workspace";
import { ConnectionsProvider } from "./stores/connections";
import { ExplorerProvider } from "./stores/explorer";
import { EditsProvider } from "./stores/edits";
import { QueriesProvider } from "./stores/queries";
import { AppShell } from "./components/shell/AppShell";

export default function App() {
  return (
    <CommandProvider>
      <KeybindProvider>
        <WorkspaceProvider>
          <ConnectionsProvider>
            <ExplorerProvider>
              <QueriesProvider>
                <EditsProvider>
                  <AppShell />
                </EditsProvider>
              </QueriesProvider>
            </ExplorerProvider>
          </ConnectionsProvider>
        </WorkspaceProvider>
      </KeybindProvider>
    </CommandProvider>
  );
}
