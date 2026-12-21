import { createEngine, type Binding, type KeyContext, type KeyEventLike, type EngineResult } from "@quak/keybinds";

export interface HttpCommand {
  id: string;
  title: string;
  group: string;
  keys: string;
  shortcuts: Binding[];
}

export const HTTP_COMMANDS: HttpCommand[] = [
  { id: "palette", title: "Open command palette", group: "Global", keys: "Cmd+P / Cmd+K", shortcuts: [{ keys: "Cmd+P", command: "palette", modes: ["normal", "insert", "visual"] }, { keys: "Cmd+K", command: "palette", modes: ["normal", "insert", "visual"] }] },
  { id: "settings", title: "Open settings", group: "Global", keys: "Cmd+,", shortcuts: [{ keys: "Cmd+,", command: "settings", modes: ["normal", "insert", "visual"] }] },
  { id: "history", title: "Request history", group: "Global", keys: "Cmd+Shift+H", shortcuts: [{ keys: "Cmd+Shift+H", command: "history", modes: ["normal", "insert", "visual"] }] },
  { id: "help", title: "Show keybindings", group: "Global", keys: "?", shortcuts: [{ keys: "?", command: "help" }] },
  { id: "save", title: "Save request file", group: "Editing", keys: "Cmd+S", shortcuts: [{ keys: "Cmd+S", command: "save", modes: ["normal", "insert", "visual"] }] },
  { id: "send", title: "Send request", group: "Requests", keys: "Cmd+Enter", shortcuts: [{ keys: "Cmd+Enter", command: "send", modes: ["normal", "insert", "visual"] }] },
  { id: "tree", title: "Focus project files", group: "Navigation", keys: "Cmd+1", shortcuts: [{ keys: "Cmd+1", command: "tree", modes: ["normal", "insert", "visual"] }] },
  { id: "editor", title: "Focus request editor", group: "Navigation", keys: "Cmd+2", shortcuts: [{ keys: "Cmd+2", command: "editor", modes: ["normal", "insert", "visual"] }] },
  { id: "response", title: "Focus response", group: "Navigation", keys: "Cmd+3", shortcuts: [{ keys: "Cmd+3", command: "response", modes: ["normal", "insert", "visual"] }] },
 { id: "tab-prev", title: "Previous request tab", group: "Navigation", keys: "Shift+H", shortcuts: [{ keys: "H", command: "tab-prev", modes: ["normal"] }] },
 { id: "tab-next", title: "Next request tab", group: "Navigation", keys: "Shift+L", shortcuts: [{ keys: "L", command: "tab-next", modes: ["normal"] }] },
  { id: "pane-left", title: "Focus pane to the left", group: "Navigation", keys: "Ctrl+H", shortcuts: [{ keys: "Ctrl+H", command: "pane-left", modes: ["normal", "insert", "visual"] }] },
  { id: "pane-right", title: "Focus pane to the right", group: "Navigation", keys: "Ctrl+L", shortcuts: [{ keys: "Ctrl+L", command: "pane-right", modes: ["normal", "insert", "visual"] }] },
  { id: "new", title: "New HTTP file", group: "Editing", keys: "Cmd+N", shortcuts: [{ keys: "Cmd+N", command: "new", modes: ["normal", "insert", "visual"] }] },
  { id: "open", title: "Open project", group: "Navigation", keys: "Cmd+O", shortcuts: [{ keys: "Cmd+O", command: "open", modes: ["normal", "insert", "visual"] }] },
  { id: "next", title: "Next file", group: "Navigation", keys: "]", shortcuts: [{ keys: "]", command: "next" }] },
  { id: "previous", title: "Previous file", group: "Navigation", keys: "[", shortcuts: [{ keys: "[", command: "previous" }] },
  { id: "close", title: "Close current file", group: "Editing", keys: "Cmd+W", shortcuts: [{ keys: "Cmd+W", command: "close", modes: ["normal", "insert", "visual"] }] },
];

export function createHttpKeybinds() {
  return createEngine({ bindings: HTTP_COMMANDS.flatMap((command) => command.shortcuts) });
}

export type { EngineResult, KeyContext, KeyEventLike };
