import { createEffect, createSignal, onCleanup, onMount, Show } from "solid-js";
import type * as Monaco from "monaco-editor";
import "monaco-editor/esm/vs/editor/contrib/wordOperations/browser/wordOperations.js";
import type { SqlCompletionItem } from "../../lib/sqlCompletion";
import { statementAtCursor } from "../../lib/sqlStatements";
import { normalizeMonacoColor } from "../../lib/monacoTheme";
import type { VimAdapterInstance } from "monaco-vim";
import { Spinner } from "@quak/ui";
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
  /** Compact one-line expression mode used by table filters. */
  compact?: boolean;
  autoFocus?: boolean;
  onSubmit?: () => void;
  onEscape?: () => void;
  ariaLabel?: string;
  placeholder?: string;
  ref?: (handle: SqlEditorHandle) => void;
}

/** Lazy Monaco + Vim adapter. Feature code never imports Monaco directly. */
export function SqlEditor(props: SqlEditorProps) {
  let container: HTMLDivElement | undefined;
  let vimStatus: HTMLDivElement | undefined;
  let editor: Monaco.editor.IStandaloneCodeEditor | undefined;
  let vim: VimAdapterInstance | undefined;
  let vimApi: { Vim: { handleKey: (adapter: VimAdapterInstance, key: string) => void } } | undefined;
  let completion: { dispose: () => void } | undefined;
  let nativeSelectionKeys: Array<{ dispose: () => void }> = [];
  let syncNativeSelectionKeys: ((vimEnabled: boolean) => void) | undefined;
  let observer: MutationObserver | undefined;
  let vimObserver: MutationObserver | undefined;
  let startVim: (() => void) | undefined;
  let syncing = false;
  const commands = useCommands();
  const keys = useKeybinds();
  const preferences = usePreferences();
  const [ready, setReady] = createSignal(false);
  const [error, setError] = createSignal("");

  function isVimInsert() {
    return (vim as (VimAdapterInstance & { state?: { vim?: { insertMode?: boolean } } }) | undefined)
      ?.state?.vim?.insertMode === true;
  }

  function enterInsertMode() {
    if (vim && vimApi && !isVimInsert()) vimApi.Vim.handleKey(vim, "i");
  }

  function stopVim() {
    vimObserver?.disconnect();
    vimObserver = undefined;
    vim?.dispose();
    vim = undefined;
    vimApi = undefined;
    vimStatus?.replaceChildren();
    props.onModeChange("normal");
  }

  async function mount() {
    try {
      const [monaco, { initVimMode, VimMode }] = await Promise.all([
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
          normalizeMonacoColor(styles.getPropertyValue(name), fallback);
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

      const previousFocus = document.activeElement;
      const instance = monaco.editor.create(container, {
        value: props.value,
        language: "sql",
        automaticLayout: true,
        // monaco-vim expects the textarea input model. Monaco 0.58's native
        // EditContext does not deliver Playwright/browser text input reliably.
        editContext: false,
        quickSuggestions: { other: true, comments: false, strings: false },
        fontFamily: '"Geist Mono", ui-monospace, "SF Mono", Menlo, monospace',
        fontSize: props.compact ? 12 : 13,
        lineHeight: props.compact ? 20 : 24,
        lineNumbers: props.compact ? "off" : "on",
        glyphMargin: !props.compact,
        folding: !props.compact,
        lineDecorationsWidth: props.compact ? 8 : undefined,
        lineNumbersMinChars: props.compact ? 0 : undefined,
        wordWrap: "off",
        scrollbar: props.compact ? { vertical: "hidden", horizontal: "auto", handleMouseWheel: false } : undefined,
        minimap: { enabled: false },
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        padding: props.compact ? { top: 4, bottom: 2 } : { top: 12, bottom: 12 },
        renderLineHighlight: props.compact ? "none" : "all",
        fixedOverflowWidgets: true,
        tabSize: 2,
        insertSpaces: true,
      });
      // Native macOS word selection belongs to non-Vim editing. Do not
      // compete with monaco-vim's visual-mode selection implementation.
      syncNativeSelectionKeys = (vimEnabled: boolean) => {
        nativeSelectionKeys.forEach((binding) => binding.dispose());
        nativeSelectionKeys = [];
        if (vimEnabled) return;
        nativeSelectionKeys = [
          monaco.editor.addKeybindingRule({
            keybinding: monaco.KeyMod.Alt | monaco.KeyMod.Shift | monaco.KeyCode.LeftArrow,
            command: "cursorWordLeftSelect",
          }),
          monaco.editor.addKeybindingRule({
            keybinding: monaco.KeyMod.Alt | monaco.KeyMod.Shift | monaco.KeyCode.RightArrow,
            command: "cursorWordRightSelect",
          }),
        ];
      };
      syncNativeSelectionKeys(preferences.state.vimNavigation);
      editor = instance;

      completion = monaco.languages.registerCompletionItemProvider("sql", {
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

      // FROM/JOIN initially have no referenced table. Re-request as its name is
      // typed so the async provider can fetch and then filter that table's columns.
      instance.onDidChangeModelContent((event) => {
        const text = event.changes[event.changes.length - 1]?.text ?? "";
        if (/^[A-Za-z0-9_$\u0080-\uFFFF ."]$/.test(text)) {
          queueMicrotask(() => {
            if (!instance.getModel()?.isDisposed()) {
        instance.trigger("quak", "hideSuggestWidget", {});
        instance.trigger("quak", "editor.action.triggerSuggest", {});
      }
          });
        }
      });

      // Resolve commands before monaco-vim; remaps and defaults share one path.
      instance.onKeyDown((event) => {
        const browserEvent = event.browserEvent;
        if ((browserEvent.metaKey || browserEvent.ctrlKey) && browserEvent.key.toLowerCase() === "k") {
          event.preventDefault();
          event.stopPropagation();
          instance.trigger("quak", "editor.action.triggerSuggest", {});
          return;
        }
        if (props.compact && browserEvent.key === "Enter") {
          if (browserEvent.metaKey || browserEvent.ctrlKey) {
            event.preventDefault();
            event.stopPropagation();
            props.onSubmit?.();
          } else if (!container?.querySelector(".suggest-widget.visible")) {
            // Keep one line; when suggestions are open Monaco accepts with Enter.
            event.preventDefault();
            event.stopPropagation();
          }
          return;
        }
        if (props.compact && browserEvent.key === "Escape" && keys.mode() === "normal") {
          event.preventDefault();
          event.stopPropagation();
          props.onEscape?.();
          return;
        }
        if (!preferences.state.vimNavigation && !browserEvent.metaKey && !browserEvent.ctrlKey && !browserEvent.altKey && browserEvent.key !== "Escape") return;
        const stroke = normalizeStroke(browserEvent);
        if (!stroke) return;
        const mode = keys.mode();
        const match = commands.commands().find((command) => {
          const scope = command.scope ?? "global";
          const modes: VimMode[] = command.modes ?? ["normal", "visual"];
          const strokes = command.keys ? parseKeys(command.keys) : [];
          return (scope === "global" || scope === "editor") &&
            modes.includes(mode) && strokes.length === 1 && strokes[0] === stroke;
        });
        if (match) {
          event.preventDefault();
          event.stopPropagation();
          void commands.run(match.id);
        }
      });
      instance.onDidChangeModelContent(() => {
        if (!syncing) props.onChange(instance.getValue());
      });
      instance.onDidFocusEditorText(() => {
        if (props.compact) {
          enterInsertMode();
          props.onModeChange(preferences.state.vimNavigation ? "insert" : "normal");
        }
        props.onFocus();
      });
      instance.onDidBlurEditorText(() => {
        if (props.compact) {
          if (vim && vimApi && isVimInsert()) vimApi.Vim.handleKey(vim, "Escape");
          props.onModeChange("normal");
        }
      });
      instance.onDidChangeCursorPosition((event) =>
        props.onCursor(event.position.lineNumber, event.position.column),
      );

      startVim = () => {
        if (!vimStatus || vim) return;
        vim = initVimMode(instance, vimStatus);
        vimApi = VimMode as unknown as NonNullable<typeof vimApi>;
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
      };
      if (preferences.state.vimNavigation) startVim();
      setReady(true);
      props.ref?.({
        focus: () => editor?.focus(),
        enterInsertMode,
        selectedSql: () => {
          if (!editor) return "";
          const selection = editor.getSelection();
          return selection ? editor.getModel()?.getValueInRange(selection) ?? "" : "";
        },
        currentStatement: () => {
          const model = editor?.getModel();
          const position = editor?.getPosition();
          return model && position ? statementAtCursor(model.getValue(), model.getOffsetAt(position)) : "";
        },
      });
      if (props.autoFocus !== false) instance.focus();
      else {
        const active = document.activeElement;
        if (active instanceof HTMLElement && container?.contains(active)) active.blur();
        if (previousFocus instanceof HTMLElement && previousFocus.isConnected && previousFocus !== document.body) {
          previousFocus.focus();
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  createEffect(() => {
    const enabled = preferences.state.vimNavigation;
    if (!ready()) return;
    syncNativeSelectionKeys?.(enabled);
    if (enabled) startVim?.();
    else stopVim();
  });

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
    startVim = undefined;
    completion?.dispose();
    nativeSelectionKeys.forEach((binding) => binding.dispose());
    nativeSelectionKeys = [];
    syncNativeSelectionKeys = undefined;
    editor?.dispose();
  });

  return (
    <div class="sql-editor-shell" classList={{ "sql-editor-compact": props.compact === true }}>
      <Show when={!error()} fallback={<pre class="sql-editor-error">{error()}</pre>}>
        <Show when={!ready()} fallback={null}>
          <div class="sql-editor-loading"><Spinner /> Loading SQL editor…</div>
        </Show>
        <div ref={container} class="sql-editor" aria-label={props.ariaLabel ?? "SQL query editor"} />
        <Show when={props.compact && !props.value && props.placeholder}>
          <span class="sql-editor-placeholder">{props.placeholder}</span>
        </Show>
      </Show>
      {/* monaco-vim requires a status node; the footer renders its state. */}
      <div ref={vimStatus} class="sql-editor-vim-source" hidden />
    </div>
  );
}
