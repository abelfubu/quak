import type * as Monaco from "monaco-editor";
import { MonacoEditor, type MonacoConfigureContext, type MonacoEditorHandle } from "@quak/editor";
import type { SqlCompletionItem } from "../../lib/sqlCompletion";
import { statementAtCursor } from "../../lib/sqlStatements";
import { useCommands } from "../../lib/commands/registry";
import { useKeybinds } from "../../lib/keybinds/manager";
import { usePreferences } from "../../stores/preferences";
import { normalizeStroke, parseKeys, type VimMode } from "../../lib/keybinds/engine";
import "./SqlEditor.css";

export interface SqlEditorHandle {
  focus: () => void;
  enterInsertMode: () => void;
  selectedSql: () => string;
  currentStatement: () => string;
}

export interface SqlEditorProps {
  value: string;
  onChange: (value: string) => void;
  onFocus: () => void;
  onModeChange: (mode: string) => void;
  onCursor: (line: number, column: number) => void;
  getCompletions?: (sql: string) => Promise<SqlCompletionItem[]>;
  compact?: boolean;
  autoFocus?: boolean;
  onSubmit?: () => void;
  onEscape?: () => void;
  ariaLabel?: string;
  placeholder?: string;
  ref?: (handle: SqlEditorHandle) => void;
}

/** SQL adapter over the shared Monaco/Vim host. */
export function SqlEditor(props: SqlEditorProps) {
  const commands = useCommands();
  const keys = useKeybinds();
  const preferences = usePreferences();
  let handle: MonacoEditorHandle | undefined;
  let monacoEditor: Monaco.editor.IStandaloneCodeEditor | undefined;

  function configure({ monaco, editor }: MonacoConfigureContext) {
    monacoEditor = editor;
    const completion = monaco.languages.registerCompletionItemProvider("sql", {
      triggerCharacters: [".", " ", "\""],
      provideCompletionItems: async (model, position) => {
        const word = model.getWordUntilPosition(position);
        const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);
        const items = await props.getCompletions?.(model.getValue()) ?? [];
        if (model.isDisposed()) return { suggestions: [] };
        return {
          suggestions: items.map((item) => ({
            label: item.label,
            detail: item.detail,
            insertText: item.insertText ?? item.label,
            filterText: item.filterText ?? item.label,
            kind: item.kind === "Keyword" ? monaco.languages.CompletionItemKind.Keyword
              : item.kind === "Table" ? monaco.languages.CompletionItemKind.Class
                : item.kind === "View" ? monaco.languages.CompletionItemKind.Interface
                  : monaco.languages.CompletionItemKind.Field,
            range,
            sortText: item.kind === "Column" ? `0${item.label}` : item.kind === "Table" ? `1${item.label}` : `2${item.label}`,
          })),
        };
      },
    });

    // FROM/JOIN initially have no referenced table. Re-request as its name is typed.
    const listener = editor.onDidChangeModelContent((event) => {
      const text = event.changes[event.changes.length - 1]?.text ?? "";
      if (/^[A-Za-z0-9_$\u0080-\uFFFF ."]$/.test(text)) {
        queueMicrotask(() => {
          if (!editor.getModel()?.isDisposed()) {
            editor.trigger("quak", "hideSuggestWidget", {});
            editor.trigger("quak", "editor.action.triggerSuggest", {});
          }
        });
      }
    });
    return () => { completion.dispose(); listener.dispose(); };
  }

  function onKeyDown(event: Monaco.IKeyboardEvent): boolean {
    const browserEvent = event.browserEvent;
    if ((browserEvent.metaKey || browserEvent.ctrlKey) && browserEvent.key.toLowerCase() === "k") {
      event.preventDefault();
      event.stopPropagation();
      monacoEditor?.trigger("quak", "editor.action.triggerSuggest", {});
      return true;
    }
    if (!preferences.state.vimNavigation && !browserEvent.metaKey && !browserEvent.ctrlKey && !browserEvent.altKey && browserEvent.key !== "Escape") return false;
    const stroke = normalizeStroke(browserEvent);
    if (!stroke) return false;
    const mode = keys.mode();
    const match = commands.commands().find((command) => {
      const scope = command.scope ?? "global";
      const modes: VimMode[] = command.modes ?? ["normal", "visual"];
      const strokes = command.keys ? parseKeys(command.keys) : [];
      return (scope === "global" || scope === "editor") && modes.includes(mode) && strokes.length === 1 && strokes[0] === stroke;
    });
    if (!match) return false;
    event.preventDefault();
    event.stopPropagation();
    void commands.run(match.id);
    return true;
  }

  return <MonacoEditor
    value={props.value}
    language="sql"
    languageLoader={() => import("monaco-editor/languages/definitions/sql/register.js")}
    onChange={props.onChange}
    onFocus={props.onFocus}
    onModeChange={props.onModeChange}
    onCursor={props.onCursor}
    vimEnabled={preferences.state.vimNavigation}
    compact={props.compact}
    autoFocus={props.autoFocus}
    onSubmit={props.onSubmit}
    onEscape={props.onEscape}
    ariaLabel={props.ariaLabel ?? "SQL query editor"}
    placeholder={props.placeholder}
    class={`sql-editor-shell ${props.compact ? "sql-editor-compact" : ""}`}
    editorClass="sql-editor"
    vimStatusClass="sql-editor-vim-source"
    loadingLabel="Loading SQL editor…"
    configure={configure}
    onKeyDown={onKeyDown}
    ref={(value) => {
      handle = value;
      props.ref?.({
        focus: () => handle?.focus(),
        enterInsertMode: () => handle?.enterInsertMode(),
        selectedSql: () => handle?.selectedText() ?? "",
        currentStatement: () => statementAtCursor(handle?.getValue() ?? "", handle?.cursorOffset() ?? 0),
      });
    }}
  />;
}
