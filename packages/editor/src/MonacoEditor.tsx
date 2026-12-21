import { createEffect, createSignal, onCleanup, onMount, Show } from "solid-js";
import type * as Monaco from "monaco-editor";
import "monaco-editor/esm/vs/editor/contrib/wordOperations/browser/wordOperations.js";
import type { VimAdapterInstance } from "monaco-vim";
import { cx, Spinner } from "@quak/ui";
import { normalizeMonacoColor } from "./monacoTheme";
import "./MonacoEditor.css";

export type EditorMode = "normal" | "insert" | "visual";

export interface MonacoEditorHandle {
  focus: () => void;
  enterInsertMode: () => void;
  selectedText: () => string;
  getValue: () => string;
  cursorOffset: () => number;
}

export interface MonacoConfigureContext {
  monaco: typeof import("monaco-editor/editor/editor.api.js");
  editor: Monaco.editor.IStandaloneCodeEditor;
}

interface ClipboardVimRegister {
  text: string;
  setText: (text: string, linewise?: boolean) => void;
  pushText: (text: string, linewise?: boolean) => void;
  clear: () => void;
  toString: () => string;
}

function createClipboardVimRegister(): ClipboardVimRegister {
  const write = (text: string) => { void navigator.clipboard?.writeText(text).catch(() => undefined); };
  return {
    text: "",
    setText(text, linewise) {
      this.text = linewise && !text.endsWith("\n") ? `${text}\n` : text;
      write(this.text);
    },
    pushText(text, linewise) { this.setText(this.text + text, linewise); },
    clear() { this.text = ""; },
    toString() { return this.text; },
  };
}

export interface MonacoEditorProps {
  value: string;
  language?: string;
  languageLoader?: () => Promise<unknown>;
  onChange: (value: string) => void;
  onFocus?: () => void;
  onModeChange?: (mode: EditorMode) => void;
  onCursor?: (line: number, column: number) => void;
  /** Register language providers or other app-specific Monaco behavior. */
  configure?: (context: MonacoConfigureContext) => void | (() => void) | { dispose: () => void };
  /** Return true when the application consumed the key event. */
  onKeyDown?: (event: Monaco.IKeyboardEvent) => boolean | void;
  vimEnabled?: boolean;
  /** Mirror the unnamed Vim register to the system clipboard for read-only viewers. */
  vimClipboard?: boolean;
  compact?: boolean;
  autoFocus?: boolean;
  onSubmit?: () => void;
  /** Navigate application panes before Monaco or Vim consumes Ctrl+H/L. */
  onPaneNavigate?: (direction: "left" | "right") => void;
  readOnly?: boolean;
  onEscape?: () => void;
  ariaLabel?: string;
  placeholder?: string;
  class?: string;
  editorClass?: string;
  vimStatusClass?: string;
  loadingLabel?: string;
  ref?: (handle: MonacoEditorHandle) => void;
}

/** Shared Monaco/Vim host. Language features and application commands stay in adapters. */
export function MonacoEditor(props: MonacoEditorProps) {
  let container: HTMLDivElement | undefined;
  let vimStatus: HTMLDivElement | undefined;
  let editor: Monaco.editor.IStandaloneCodeEditor | undefined;
  let vim: VimAdapterInstance | undefined;
  let vimApi: { Vim: {
    handleKey: (adapter: VimAdapterInstance, key: string) => void;
    getRegisterController?: () => { unnamedRegister: ClipboardVimRegister; registers: Record<string, ClipboardVimRegister> };
  } } | undefined;
  let nativeSelectionKeys: Array<{ dispose: () => void }> = [];
  let syncNativeSelectionKeys: ((enabled: boolean) => void) | undefined;
  let observer: MutationObserver | undefined;
  let vimObserver: MutationObserver | undefined;
  let startVim: (() => void) | undefined;
  let configurationCleanup: (() => void) | { dispose: () => void } | undefined;
  let syncing = false;
  let currentMode: EditorMode = "normal";
  const [ready, setReady] = createSignal(false);
  const [error, setError] = createSignal("");

  function publishMode(mode: EditorMode) {
    currentMode = mode;
    props.onModeChange?.(mode);
  }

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
    publishMode("normal");
  }

  async function mount() {
    try {
      const [monaco, { initVimMode, VimMode }] = await Promise.all([
        import("monaco-editor/editor/editor.api.js"),
        import("monaco-vim"),
        props.languageLoader?.(),
        import("monaco-editor/editor/contrib/suggest/browser/suggestController.js"),
      ]);
      if (!container) return;

      const global = self as unknown as { MonacoEnvironment?: Monaco.Environment };
      global.MonacoEnvironment = {
        getWorker: () => new Worker(new URL("monaco-editor/esm/vs/editor/editor.worker.js", import.meta.url), { type: "module" }),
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
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-color-theme"] });

      const previousFocus = document.activeElement;
      const instance = monaco.editor.create(container, {
        value: props.value,
        language: props.language ?? "plaintext",
        automaticLayout: true,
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
        readOnly: props.readOnly ?? false,
        readOnlyMessage: props.readOnly ? { value: "Read-only response. Use Vim motions and y to copy." } : undefined,
      });

      syncNativeSelectionKeys = (enabled) => {
        nativeSelectionKeys.forEach((binding) => binding.dispose());
        nativeSelectionKeys = [];
        if (enabled) return;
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
      syncNativeSelectionKeys(props.vimEnabled ?? false);
      editor = instance;
      configurationCleanup = props.configure?.({ monaco, editor: instance }) ?? undefined;

      instance.onKeyDown((event) => {
        if (props.onKeyDown?.(event) === true) return;
        const browserEvent = event.browserEvent;
        if (props.compact && browserEvent.key === "Enter") {
          if (browserEvent.metaKey || browserEvent.ctrlKey) {
            event.preventDefault();
            event.stopPropagation();
            props.onSubmit?.();
          } else if (!container?.querySelector(".suggest-widget.visible")) {
            event.preventDefault();
            event.stopPropagation();
          }
          return;
        }
        if (props.compact && browserEvent.key === "Escape" && currentMode === "normal") {
          event.preventDefault();
          event.stopPropagation();
          props.onEscape?.();
        }
      });
      instance.onDidChangeModelContent(() => {
        if (!syncing) props.onChange(instance.getValue());
      });
      instance.onDidFocusEditorText(() => {
        if (props.compact) {
          enterInsertMode();
          publishMode(props.vimEnabled ? "insert" : "normal");
        }
        props.onFocus?.();
      });
      instance.onDidBlurEditorText(() => {
        if (props.compact) {
          if (vim && vimApi && isVimInsert()) vimApi.Vim.handleKey(vim, "Escape");
          publishMode("normal");
        }
      });
      instance.onDidChangeCursorPosition((event) =>
        props.onCursor?.(event.position.lineNumber, event.position.column),
      );

      startVim = () => {
        if (!vimStatus || vim) return;
        vim = initVimMode(instance, vimStatus);
        vimApi = VimMode as unknown as NonNullable<typeof vimApi>;
        if (props.vimClipboard) {
          const controller = vimApi.Vim.getRegisterController?.();
          if (controller) {
            const register = createClipboardVimRegister();
            controller.unnamedRegister = register;
            controller.registers['"'] = register;
          }
        }
        const publishVimMode = () => {
          const text = vimStatus?.textContent?.toLowerCase() ?? "";
          publishMode(
            text.includes("insert")
              ? "insert"
              : text.includes("visual") || text.includes("v-line") || text.includes("v-block")
                ? "visual"
                : "normal",
          );
        };
        vimObserver = new MutationObserver(publishVimMode);
        vimObserver.observe(vimStatus, { childList: true, characterData: true, subtree: true });
        publishVimMode();
      };
      if (props.vimEnabled) startVim();
      setReady(true);
      props.ref?.({
        focus: () => editor?.focus(),
        enterInsertMode,
        selectedText: () => {
          if (!editor) return "";
          const selection = editor.getSelection();
          return selection ? editor.getModel()?.getValueInRange(selection) ?? "" : "";
        },
        getValue: () => editor?.getValue() ?? "",
        cursorOffset: () => {
          const model = editor?.getModel();
          const position = editor?.getPosition();
          return model && position ? model.getOffsetAt(position) : 0;
        },
      });
      if (props.autoFocus !== false) instance.focus();
      else {
        const active = document.activeElement;
        if (active instanceof HTMLElement && container?.contains(active)) active.blur();
        if (previousFocus instanceof HTMLElement && previousFocus.isConnected && previousFocus !== document.body) previousFocus.focus();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  createEffect(() => {
    const enabled = props.vimEnabled ?? false;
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

  function handlePaneKeyDown(event: KeyboardEvent) {
    if (!event.ctrlKey || event.metaKey || event.altKey || !["h", "l"].includes(event.key.toLowerCase())) return;
    event.preventDefault();
    event.stopPropagation();
    props.onPaneNavigate?.(event.key.toLowerCase() === "h" ? "left" : "right");
  }

  onMount(() => {
    container?.addEventListener("keydown", handlePaneKeyDown, true);
    void mount();
  });
  onCleanup(() => {
    container?.removeEventListener("keydown", handlePaneKeyDown, true);
    observer?.disconnect();
    vimObserver?.disconnect();
    vim?.dispose();
    startVim = undefined;
    if (typeof configurationCleanup === "function") configurationCleanup();
    else configurationCleanup?.dispose();
    nativeSelectionKeys.forEach((binding) => binding.dispose());
    nativeSelectionKeys = [];
    syncNativeSelectionKeys = undefined;
    editor?.dispose();
  });

  return (
    <div class={cx("quak-code-editor-shell", props.class)} classList={{ "quak-code-editor-compact": props.compact === true }}>
      <Show when={!error()} fallback={<pre class="quak-code-editor-error">{error()}</pre>}>
        <Show when={!ready()} fallback={null}>
          <div class="quak-code-editor-loading"><Spinner /> {props.loadingLabel ?? "Loading editor…"}</div>
        </Show>
        <div ref={container} class={cx("quak-code-editor", props.editorClass)} aria-label={props.ariaLabel ?? "Code editor"} />
        <Show when={props.compact && !props.value && props.placeholder}>
          <span class="quak-code-editor-placeholder">{props.placeholder}</span>
        </Show>
      </Show>
      <div ref={vimStatus} class={cx("quak-code-editor-vim-source", props.vimStatusClass)} hidden />
    </div>
  );
}
