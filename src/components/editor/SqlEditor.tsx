import { createEffect, createSignal, onCleanup, onMount, Show } from "solid-js";
import type * as Monaco from "monaco-editor";
import type { SqlCompletionItem } from "../../lib/sqlCompletion";
import { Spinner } from "../ui";
import "./SqlEditor.css";

export interface SqlEditorHandle {
  focus: () => void;
  selectedSql: () => string;
}

export interface SqlEditorProps {
  value: string;
  onChange: (value: string) => void;
  onRun: () => void;
  onSave: () => void;
  onFormat: () => void;
  onExplain: () => void;
  onPalette: () => void;
  onHelp: () => void;
  onTab: (direction: -1 | 1) => void;
  onFocus: () => void;
  onSidebar: () => void;
  onInspector: () => void;
  onModeChange: (mode: string) => void;
  onCursor: (line: number, column: number) => void;
  getCompletions?: () => Promise<SqlCompletionItem[]>;
  ref?: (handle: SqlEditorHandle) => void;
}

/** Lazy Monaco + Vim adapter. Feature code never imports Monaco directly. */
export function SqlEditor(props: SqlEditorProps) {
  let container: HTMLDivElement | undefined;
  let vimStatus: HTMLDivElement | undefined;
  let editor: Monaco.editor.IStandaloneCodeEditor | undefined;
  let vim: { dispose: () => void } | undefined;
  let completion: { dispose: () => void } | undefined;
  let observer: MutationObserver | undefined;
  let vimObserver: MutationObserver | undefined;
  let syncing = false;
  const [ready, setReady] = createSignal(false);
  const [error, setError] = createSignal("");

  async function mount() {
    try {
      const [monaco, { initVimMode }] = await Promise.all([
        import("monaco-editor/editor/editor.api.js"),
        import("monaco-vim"),
        import("monaco-editor/languages/definitions/sql/register.js"),
        import("monaco-editor/editor/contrib/suggest/browser/suggestController.js"),
      ]);
      if (!container) return;

      // Vite builds the worker as a local asset; no CDN or remote code loads.
      const global = self as unknown as { MonacoEnvironment?: Monaco.Environment };
      global.MonacoEnvironment = {
        getWorker: () => new Worker(
          new URL("../../../node_modules/monaco-editor/esm/vs/editor/editor.worker.js", import.meta.url),
          { type: "module" },
        ),
      };

      const theme = () => {
        const styles = getComputedStyle(document.documentElement);
        const token = (name: string, fallback: string) =>
          styles.getPropertyValue(name).trim() || fallback;
        monaco.editor.defineTheme("quak", {
          base: document.documentElement.dataset.theme === "light" ? "vs" : "vs-dark",
          inherit: true,
          rules: [
            { token: "keyword", foreground: "fb923c", fontStyle: "bold" },
            { token: "string", foreground: "7dd3fc" },
            { token: "number", foreground: "fdba74" },
            { token: "comment", foreground: "8b909f", fontStyle: "italic" },
            { token: "operator", foreground: "c1c6d6" },
          ],
          colors: {
            "editor.background": token("--surface-container-lowest", "#0a0e14"),
            "editor.foreground": token("--on-surface", "#dfe2eb"),
            "editorLineNumber.foreground": token("--outline", "#8b909f"),
            "editorLineNumber.activeForeground": token("--primary", "#fb923c"),
            "editor.lineHighlightBackground": token("--surface-container-low", "#181c22"),
            "editorCursor.foreground": token("--primary", "#fb923c"),
            "editor.selectionBackground": token("--tertiary-container", "#0369a1"),
            "editorLineNumber.background": token("--surface-container-lowest", "#0a0e14"),
          },
        });
        monaco.editor.setTheme("quak");
      };
      theme();
      observer = new MutationObserver(theme);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

      const instance = monaco.editor.create(container, {
        value: props.value,
        language: "sql",
        automaticLayout: true,
        // monaco-vim expects the textarea input model. Monaco 0.58's native
        // EditContext does not deliver Playwright/browser text input reliably.
        editContext: false,
        fontFamily: '"Geist Mono", ui-monospace, "SF Mono", Menlo, monospace',
        fontSize: 13,
        lineHeight: 24,
        minimap: { enabled: false },
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        padding: { top: 12, bottom: 12 },
        renderLineHighlight: "all",
        fixedOverflowWidgets: true,
        tabSize: 2,
        insertSpaces: true,
      });
      editor = instance;

      completion = monaco.languages.registerCompletionItemProvider("sql", {
        triggerCharacters: [".", " "],
        provideCompletionItems: async (model, position) => {
          const items = await props.getCompletions?.() ?? [];
          const word = model.getWordUntilPosition(position);
          const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);
          return {
            suggestions: items.map((item) => ({
              label: item.label,
              detail: item.detail,
              insertText: item.insertText ?? item.label,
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

      // Handle these before monaco-vim; otherwise Vim consumes the chords.
      instance.onKeyDown((event) => {
        const command = event.metaKey || event.ctrlKey;
        if (command && event.browserEvent.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          props.onRun();
        } else if (command && event.shiftKey && event.browserEvent.key.toLowerCase() === "b") {
          event.preventDefault();
          event.stopPropagation();
          props.onSidebar();
        } else if (command && event.shiftKey && event.browserEvent.key.toLowerCase() === "e") {
          event.preventDefault();
          event.stopPropagation();
          props.onInspector();
        } else if (
          !command &&
          !event.browserEvent.ctrlKey &&
          !event.browserEvent.altKey &&
          event.browserEvent.shiftKey &&
          ["H", "L"].includes(event.browserEvent.key) &&
          !vimStatus?.textContent?.toLowerCase().includes("insert")
        ) {
          event.preventDefault();
          event.stopPropagation();
          props.onTab(event.browserEvent.key === "L" ? 1 : -1);
        } else if (!command && !event.browserEvent.ctrlKey && !event.browserEvent.altKey && event.browserEvent.key === "?") {
          event.preventDefault();
          event.stopPropagation();
          if (vimStatus?.textContent?.toLowerCase().includes("visual")) {
            const selection = instance.getSelection();
            if (selection && !selection.isEmpty()) {
              instance.executeEdits("quak-help", [{ range: selection, text: "", forceMoveMarkers: true }]);
              props.onChange(instance.getValue());
            }
            vim?.dispose();
            if (vimStatus) vim = initVimMode(instance, vimStatus);
          }
          props.onHelp();
        } else if (command && event.browserEvent.key.toLowerCase() === "s") {
          event.preventDefault();
          event.stopPropagation();
          props.onSave();
        } else if (command && event.browserEvent.key.toLowerCase() === "p") {
          event.preventDefault();
          event.stopPropagation();
          props.onPalette();
        } else if (command && event.browserEvent.key.toLowerCase() === "k") {
          event.preventDefault();
          event.stopPropagation();
          instance.trigger("quak", "editor.action.triggerSuggest", {});
        } else if (command && event.browserEvent.key.toLowerCase() === "f") {
          event.preventDefault();
          event.stopPropagation();
          props.onFormat();
        } else if (command && event.browserEvent.key.toLowerCase() === "e") {
          event.preventDefault();
          event.stopPropagation();
          props.onExplain();
        }
      });
      instance.onDidChangeModelContent(() => {
        if (!syncing) props.onChange(instance.getValue());
      });
      instance.onDidFocusEditorText(() => props.onFocus());
      instance.onDidChangeCursorPosition((event) =>
        props.onCursor(event.position.lineNumber, event.position.column),
      );

      if (vimStatus) {
        vim = initVimMode(instance, vimStatus);
        const publishMode = () => {
          const text = vimStatus?.textContent?.toLowerCase() ?? "";
          props.onModeChange(
            text.includes("insert")
              ? "insert"
              : text.includes("visual") || text.includes("v-line") || text.includes("v-block")
                ? "visual"
                : "normal",
          );
        };
        vimObserver = new MutationObserver(publishMode);
        vimObserver.observe(vimStatus, { childList: true, characterData: true, subtree: true });
        publishMode();
      }
      setReady(true);
      props.ref?.({
        focus: () => editor?.focus(),
        selectedSql: () => {
          if (!editor) return "";
          const selection = editor.getSelection();
          return selection ? editor.getModel()?.getValueInRange(selection) ?? "" : "";
        },
      });
      instance.focus();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  createEffect(() => {
    const value = props.value;
    if (ready() && editor && editor.getValue() !== value) {
      syncing = true;
      editor.setValue(value);
      syncing = false;
    }
  });

  onMount(() => {
    void mount();
  });
  onCleanup(() => {
    observer?.disconnect();
    vimObserver?.disconnect();
    vim?.dispose();
    completion?.dispose();
    editor?.dispose();
  });

  return (
    <div class="sql-editor-shell">
      <Show when={!error()} fallback={<pre class="sql-editor-error">{error()}</pre>}>
        <Show when={!ready()} fallback={null}>
          <div class="sql-editor-loading"><Spinner /> Loading SQL editor…</div>
        </Show>
        <div ref={container} class="sql-editor" aria-label="SQL query editor" />
      </Show>
      {/* monaco-vim requires a status node; the footer renders its state. */}
      <div ref={vimStatus} class="sql-editor-vim-source" hidden />
    </div>
  );
}
