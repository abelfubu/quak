import { createMemo } from "solid-js";
import {
  CommandPalette as SharedCommandPalette,
  type CommandPaletteItem,
  type CommandPaletteScope,
} from "@quak/ui";
import { useCommands } from "../../lib/commands/registry";
import { type Theme } from "../../stores/preferences";
import { usePreferences } from "../../stores/preferences";
import { useConnections } from "../../stores/connections";
import { useExplorer } from "../../stores/explorer";
import { useQueries } from "../../stores/queries";
import { useWorkspace } from "../../stores/workspace";

const SCOPES: CommandPaletteScope[] = [
  { id: "all", label: "All" },
  { id: "table", label: "Tables" },
  { id: "query", label: "Queries" },
  { id: "action", label: "Actions" },
  { id: "theme", label: "Themes" },
  { id: "connection", label: "Connections" },
];

const formatRows = (count: number) =>
  count < 0 ? "unknown rows" : `${new Intl.NumberFormat().format(count)} rows`;

/** quak db actions supplied to the shared suite palette primitive. */
export function CommandPalette(props: { open: boolean; onClose: () => void }) {
  const registry = useCommands();
  const connections = useConnections();
  const explorer = useExplorer();
  const queries = useQueries();
  const preferences = usePreferences();
  const ws = useWorkspace();

  const items = createMemo<CommandPaletteItem[]>(() => [
    ...connections.state.connections.flatMap((connection) =>
      (connection.tables ?? []).map<CommandPaletteItem>((table) => ({
        id: `table:${connection.config.id}:${table.schema}.${table.name}`,
        scope: "table",
        icon: table.kind.includes("view") ? "view" : "table",
        title: `${table.schema}.${table.name}`,
        meta: formatRows(table.rowEstimate),
        run: () => {
          explorer.select(connection.config.id);
          ws.openTab("table", table.name, {
            connId: connection.config.id,
            schema: table.schema,
            table: table.name,
          });
        },
      })),
    ),
    ...queries.saved.map<CommandPaletteItem>((savedQuery) => {
      const targetId = savedQuery.scope.kind === "connection" ? savedQuery.scope.connectionId : explorer.state.selection.connId ?? "";
      const target = targetId ? connections.find(targetId) : undefined;
      const incompatible = target ? target.config.engine !== savedQuery.engine : false;
      return {
        id: `query:${savedQuery.id}`,
        scope: "query",
        icon: "code",
        title: savedQuery.name,
        meta: savedQuery.scope.kind === "global"
          ? `Global · ${savedQuery.engine}`
          : target?.config.name ?? "Unavailable connection",
        disabled: incompatible || (savedQuery.scope.kind === "connection" && !target),
        run: async () => {
          if (target && connections.find(target.config.id)?.status !== "connected") await connections.connect(target.config);
          if (target && connections.find(target.config.id)?.status !== "connected") return;
          if (targetId) explorer.select(targetId);
          ws.openTab("editor", savedQuery.name, undefined, { sql: savedQuery.sql, connId: targetId, savedId: savedQuery.id });
        },
      };
    }),
    ...registry.commands().map<CommandPaletteItem>((command) => ({
      id: `action:${command.id}`,
      scope: "action",
      icon: "bolt",
      title: command.title,
      meta: command.group,
      keys: command.keys,
      disabled: command.when ? !command.when() : false,
      run: () => registry.run(command.id),
    })),
    ...(["system", "dark", "light"] as Theme[]).map<CommandPaletteItem>((theme) => ({
      id: `theme:${theme}`,
      scope: "theme",
      icon: theme === "dark" ? "moon" : "sun",
      title: `Theme: ${theme === "system" ? "System" : theme === "dark" ? "GitHub Dark" : "GitHub Light"}`,
      meta: "Theme",
      run: () => preferences.update({ theme }),
    })),
    ...connections.state.connections.map<CommandPaletteItem>((connection) => ({
      id: `connection:${connection.config.id}`,
      scope: "connection",
      icon: "database",
      title: `Switch connection: ${connection.config.name}`,
      meta: `${connection.config.host}/${connection.config.database}`,
      run: async () => {
        await connections.connect(connection.config);
        if (connections.find(connection.config.id)?.status === "connected") explorer.select(connection.config.id);
      },
    })),
  ]);

  return (
    <SharedCommandPalette
      open={props.open}
      onClose={props.onClose}
      items={items()}
      scopes={SCOPES}
      placeholder="Jump to table, run action, or switch theme..."
    />
  );
}
