import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { MonacoEditor, type MonacoEditorHandle } from "@quak/editor";
import { createHttpAppearance } from "./appearance";
import { AppearanceSettings, Badge, Button, CommandPalette, ContextTabs, EmptyState, FilterInput, Icon, IconButton, Kbd, Modal, ProductLabel, QuakLogo, Spinner, startWindowDrag, StatusBar, type CommandPaletteItem } from "@quak/ui";
import { WorkspaceFileTree, type WorkspaceNode } from "@quak/workspace";
import { KeybindSheet } from "@quak/ui";
import { open as openDirectory } from "@tauri-apps/plugin-dialog";
import { createHttpKeybinds, HTTP_COMMANDS } from "./lib/commands";
import { executeRequest } from "./lib/client";
import { readHistory, recordHistory, type HttpHistoryEntry } from "./lib/history";
import { configureHttpIntellisense } from "./lib/intellisense";
import { type HttpResponse, parseDotEnv, requestAtLine } from "./lib/http";
import { browserFileSystem, createTauriFileSystem, isNative, loadDirectory, nativePath } from "./lib/workspace";
import type { HttpTab } from "./lib/http";

const DEFAULT_REQUEST = "GET https://api.example.com/health\nAccept: application/json\n";
const STORAGE = "quak.http.workspace.v1";

async function loadHttpLanguage() {
  const { languages } = await import("monaco-editor/editor/editor.api.js");
  if (languages.getLanguages().some((language) => language.id === "http")) return;
  languages.register({ id: "http" });
  languages.setMonarchTokensProvider("http", {
    defaultToken: "",
    tokenizer: {
      root: [
        [/^\s*(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/, "keyword"],
        [/https?:\/\/[^\s]+/, "string"],
        [/\{\{[^}]+\}\}/, "variable"],
        [/^\s*[\w-]+(?=\s*:)/, "type"],
        [/^\s*#.*$/, "comment"],
        [/^\s*\/\/.*$/, "comment"],
        [/"(?:[^"\\]|\\.)*"/, "string"],
        [/\b-?\d+(?:\.\d+)?\b/, "number"],
      ],
    },
  });
  languages.setLanguageConfiguration("http", { comments: { lineComment: "#" } });
}

export function App() {
  const appearance = createHttpAppearance();
  const [root, setRoot] = createSignal("");
  const [nodes, setNodes] = createSignal<WorkspaceNode[]>([]);
  const [tabs, setTabs] = createSignal<HttpTab[]>([]);
  const [activeId, setActiveId] = createSignal<string | null>(null);
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [filter, setFilter] = createSignal("");
  const [flat, setFlat] = createSignal(false);
  const [responseTab, setResponseTab] = createSignal("Body");
 const [history, setHistory] = createSignal<HttpHistoryEntry[]>([]);
 const [historyOpen, setHistoryOpen] = createSignal(false);
 const [cursorLine, setCursorLine] = createSignal(1);
  const [environment, setEnvironment] = createSignal("local");
  const [environmentOpen, setEnvironmentOpen] = createSignal(false);
  const [environments, setEnvironments] = createSignal<Record<string, Record<string, string>>>({ local: {}, production: {} });
  const environmentOptions = createMemo(() => Object.keys(environments()).map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })));
  const [variables, setVariables] = createSignal<Record<string, string>>({});
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal("");
  const [paletteOpen, setPaletteOpen] = createSignal(false);
  const [helpOpen, setHelpOpen] = createSignal(false);
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [newOpen, setNewOpen] = createSignal(false);
  const [newPath, setNewPath] = createSignal("requests/new-request.http");
  const [vimMode, setVimMode] = createSignal<"normal" | "insert" | "visual">("normal");
  const [scope, setScope] = createSignal<"tree" | "editor" | "response">("tree");
  const [vimEnabled, setVimEnabled] = createSignal(true);
  const [projectLoading, setProjectLoading] = createSignal(false);
  const fs = isNative() ? createTauriFileSystem() : browserFileSystem();
  const keybinds = createHttpKeybinds();
  let treeRef: HTMLDivElement | undefined;
  let editorHandle: MonacoEditorHandle | undefined;
  let responseRef: HTMLDivElement | undefined;
 let refreshHttpIntellisense = () => {};
  const active = createMemo(() => tabs().find((tab) => tab.id === activeId()));
 createEffect(() => { variables(); refreshHttpIntellisense(); });
  const httpFiles = createMemo(() => flatten(nodes()).filter((node) => node.kind === "file" && /\.(http|rest)$/i.test(node.path)));
  const paletteItems = createMemo<CommandPaletteItem[]>(() => [
    { id: "open", scope: "action", icon: "folder", title: "Open project", meta: root() || "Choose a folder", keys: "⌘O", run: () => void chooseProject() },
    { id: "new", scope: "action", icon: "file", title: "New HTTP file", meta: "Create a request", keys: "⌘N", run: () => { setNewOpen(true); } },
    { id: "history", scope: "action", icon: "history", title: "Request history", meta: `${history().length} saved responses`, run: () => { setHistoryOpen(true); } },
 { id: "send", scope: "action", icon: "play", title: "Send request", meta: active()?.path ?? "Open a request first", keys: "⌘↵", disabled: !active(), run: () => void send() },
    { id: "save", scope: "action", icon: "check", title: "Save request", meta: active()?.path ?? "Open a request first", keys: "⌘S", disabled: !active(), run: () => void save() },
    { id: "help", scope: "action", icon: "info", title: "Show keybindings", meta: "Keyboard reference", keys: "?", run: () => { setHelpOpen(true); } },
    { id: "settings", scope: "action", icon: "settings", title: "Settings", meta: "Appearance and Vim", run: () => { setSettingsOpen(true); } },
  ]);

  onMount(() => {
    const saved = localStorage.getItem(STORAGE);
    if (saved) {
      try {
        const state = JSON.parse(saved) as { root?: string; vim?: boolean };
        if (state.vim !== undefined) setVimEnabled(state.vim);
        if (state.root) void loadProject(state.root);
      } catch { /* ignore old browser state */ }
    }
    if (!root() && !isNative()) void loadProject("/demo");
    const listener = (event: KeyboardEvent) => {
      if (paletteOpen() || helpOpen() || settingsOpen() || newOpen()) return;
      const result = keybinds.handle(event, { mode: vimMode(), scope: scope() });
      if (result.type !== "matched") return;
      event.preventDefault();
      void runCommand(result.command);
    };
    window.addEventListener("keydown", listener);
    onCleanup(() => window.removeEventListener("keydown", listener));
  });

  createEffect(() => {
    localStorage.setItem(STORAGE, JSON.stringify({ root: root(), vim: vimEnabled() }));
  });

  async function loadEnvironments(path: string, loaded: WorkspaceNode[]) {
 const environmentFiles = flatten(loaded).filter((node) => node.kind === "file" && /^environments\/[^/]+\.json$/i.test(node.path));
 const loadedEnvironments: Record<string, Record<string, string>> = {};
 let dotEnv: Record<string, string> = {};
 try { dotEnv = parseDotEnv(await fs.readFile(nativePath(path, ".env"))); } catch { /* .env is optional. */ }
 try {
 const bundled = JSON.parse(await fs.readFile(nativePath(path, "environments.json")));
 if (bundled && typeof bundled === "object" && !Array.isArray(bundled)) {
 const shared = bundled.variables && typeof bundled.variables === "object" && !Array.isArray(bundled.variables) ? bundled.variables : {};
 for (const [name, values] of Object.entries(bundled)) {
 if (name !== "variables" && values && typeof values === "object" && !Array.isArray(values)) loadedEnvironments[name] = { ...dotEnv, ...shared, ...values } as Record<string, string>;
 }
 }
 } catch { /* A project may use only environments/<name>.json files. */ }
 for (const file of environmentFiles) {
 try {
 const values = JSON.parse(await fs.readFile(nativePath(path, file.path)));
 if (values && typeof values === "object" && !Array.isArray(values)) {
 const { variables: shared, ...specific } = values;
 loadedEnvironments[file.path.split("/").pop()!.replace(/\.json$/i, "")] = { ...dotEnv, ...(shared && typeof shared === "object" ? shared : {}), ...specific };
 }
 } catch (cause) { setError(`Invalid environment ${file.path}: ${cause instanceof Error ? cause.message : String(cause)}`); }
 }
 if (Object.keys(dotEnv).length && !loadedEnvironments.local) loadedEnvironments.local = { ...dotEnv };
 if (Object.keys(loadedEnvironments).length) {
 setEnvironments(loadedEnvironments);
 const nextEnvironment = loadedEnvironments[environment()] ? environment() : Object.keys(loadedEnvironments)[0];
 setEnvironment(nextEnvironment);
 setVariables(loadedEnvironments[nextEnvironment]);
 }
}

async function loadProject(path: string) {
    setProjectLoading(true); setError("");
    try {
      const loaded = await loadDirectory(fs, path);
      setRoot(path); setNodes(loaded); setTabs([]); setActiveId(null); setSelectedId(null);
      setHistory(readHistory(path));
      await loadEnvironments(path, loaded);
      const first = flatten(loaded).find((node) => node.kind === "file" && /\.(http|rest)$/i.test(node.path));
      if (first) await openFile(first);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setProjectLoading(false); }
  }

  async function chooseProject() {
    if (!isNative()) { await loadProject("/demo"); return; }
    const selected = await openDirectory({ directory: true, multiple: false, title: "Open HTTP project" });
    if (typeof selected === "string") await loadProject(selected);
  }

  function restoreHistory(entry: HttpHistoryEntry) {
 const tab = active();
 if (!tab) return;
 setTabs((current) => current.map((item) => item.id === tab.id ? { ...item, response: entry.response, error: undefined } : item));
 setResponseTab("Body");
 setHistoryOpen(false);
}

function selectEnvironment(value: string) {
 setEnvironment(value);
 setEnvironmentOpen(false);
 setVariables(environments()[value] ?? {});
}

async function openFile(node: WorkspaceNode) {
    if (node.kind !== "file") return;
    setSelectedId(node.id); setScope("editor");
    const id = `file:${node.path}`;
    const existing = tabs().find((tab) => tab.id === id);
    if (existing) { setActiveId(id); queueMicrotask(() => editorHandle?.focus()); return; }
    try {
      const content = await fs.readFile(nativePath(root(), node.path));
      const tab: HttpTab = { id, path: node.path, content, savedContent: content };
      setTabs((current) => [...current, tab]); setActiveId(id);
      queueMicrotask(() => editorHandle?.focus());
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  }

  function updateContent(content: string) {
    const id = activeId();
    if (!id) return;
    setTabs((current) => current.map((tab) => tab.id === id ? { ...tab, content } : tab));
  }

  async function save() {
    const tab = active();
    if (!tab) return;
    try {
      await fs.writeFile(nativePath(root(), tab.path), tab.content);
      setTabs((current) => current.map((item) => item.id === tab.id ? { ...item, savedContent: item.content } : item));
      if (/^\.env$/i.test(tab.path) || /^environments(?:\/|\.json$)/i.test(tab.path)) await loadEnvironments(root(), nodes());
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  }

  async function send() {
    const tab = active();
    if (!tab) return;
    setLoading(true); setError("");
    try {
      const response = await executeRequest(tab.content, variables(), cursorLine());
      setHistory(recordHistory(root(), { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, createdAt: Date.now(), path: tab.path, request: requestAtLine(tab.content, cursorLine(), variables()), response }));
      setTabs((current) => current.map((item) => item.id === tab.id ? { ...item, response, error: undefined } : item));
      setResponseTab("Body");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setTabs((current) => current.map((item) => item.id === tab.id ? { ...item, error: message } : item));
      setError(message);
    } finally { setLoading(false); }
  }

  async function createFile() {
    const path = newPath().trim().replace(/^\/+/, "");
    const isEnvironment = /^\.env$/i.test(path) || /^environments(?:\/|\.json$)/i.test(path);
    if (!/\.(http|rest)$/i.test(path) && !isEnvironment) { setError("Use a .http, .rest, .env, or environment JSON file"); return; }
    try {
      const parent = path.split("/").slice(0, -1).join("/");
      if (parent) await fs.createDirectory(nativePath(root(), parent));
      await fs.writeFile(nativePath(root(), path), isEnvironment ? (path === ".env" ? "HOST=http://localhost:3000\n" : "{}\n") : DEFAULT_REQUEST);
      setNewOpen(false); setNewPath("requests/new-request.http");
      await loadProject(root());
      await openFile({ id: `file:${path}`, path, name: path.split("/").pop()!, kind: "file" });
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  }

  function closeTab(id: string) {
    const remaining = tabs().filter((tab) => tab.id !== id);
    setTabs(remaining);
    if (activeId() === id) setActiveId(remaining.at(-1)?.id ?? null);
  }

  function selectRelativeTab(delta: number) {
 const items = tabs();
 if (items.length < 2) return;
 const index = Math.max(0, items.findIndex((tab) => tab.id === activeId()));
 const next = items[(index + delta + items.length) % items.length];
 setActiveId(next.id);
 setScope("editor");
 queueMicrotask(() => editorHandle?.focus());
}

function handleTabKey(event: { browserEvent: KeyboardEvent; preventDefault: () => void; stopPropagation: () => void }) {
 const key = event.browserEvent.key;
 if (!event.browserEvent.shiftKey || event.browserEvent.ctrlKey || event.browserEvent.metaKey || event.browserEvent.altKey || (key !== "H" && key !== "L")) return false;
 event.preventDefault();
 event.stopPropagation();
 selectRelativeTab(key === "H" ? -1 : 1);
 return true;
}

function navigatePane(direction: "left" | "right") {
    const next = direction === "right"
      ? scope() === "tree" ? "editor" : "response"
      : scope() === "response" ? "editor" : "tree";
    setScope(next);
    if (next === "editor") editorHandle?.focus();
    else if (next === "tree") treeRef?.focus();
    else {
      const target = responseRef?.querySelector<HTMLElement>(".monaco-editor textarea, .http-response-content");
      if (target) target.focus();
      else responseRef?.focus();
    }
  }

  function moveFile(direction: number) {
    const files = httpFiles();
    if (!files.length) return;
    const index = files.findIndex((file) => `file:${file.path}` === activeId());
    void openFile(files[(index + direction + files.length) % files.length]);
  }

  async function runCommand(id: string) {
    if (id === "palette") setPaletteOpen(true);
    else if (id === "settings") setSettingsOpen(true);
    else if (id === "history") setHistoryOpen(true);
    else if (id === "help") setHelpOpen(true);
    else if (id === "save") await save();
    else if (id === "send") await send();
    else if (id === "tree") { setScope("tree"); treeRef?.focus(); }
    else if (id === "editor") { setScope("editor"); editorHandle?.focus(); }
    else if (id === "response") { setScope("response"); responseRef?.focus(); }
 else if (id === "pane-left") navigatePane("left");
 else if (id === "tab-prev") selectRelativeTab(-1);
 else if (id === "tab-next") selectRelativeTab(1);
 else if (id === "pane-right") navigatePane("right");
    else if (id === "new") setNewOpen(true);
    else if (id === "open") await chooseProject();
    else if (id === "next") moveFile(1);
    else if (id === "previous") moveFile(-1);
    else if (id === "close" && activeId()) closeTab(activeId()!);
  }

  return <div class="http-app">
    <header class="http-header" data-tauri-drag-region onMouseDown={startWindowDrag}>
      <div class="http-brand"><QuakLogo class="http-wordmark" /><ProductLabel>http</ProductLabel></div>
      <button class="http-project" onClick={() => void chooseProject()} title="Open project"><Icon name="folder" size={15} />{projectLoading() ? "Loading…" : root() ? root().split("/").pop() : "Open project"}</button>
      <Show when={active()}><span class="http-breadcrumb">{active()!.path}</span></Show>
      <span class="http-header-spacer" />
      <div class="http-header-actions">
        <div class="http-env" onKeyDown={(event) => { if (event.key === "Escape") setEnvironmentOpen(false); }}>
 <button class="http-env-trigger" type="button" aria-label="Select environment" aria-haspopup="listbox" aria-expanded={environmentOpen()} onClick={() => setEnvironmentOpen(!environmentOpen())}><Icon name="globe" size={13} /><span>{environmentOptions().find((option) => option.value === environment())?.label}</span><Icon name="chevron-down" size={12} /></button>
 <Show when={environmentOpen()}><div class="http-env-menu" role="listbox" aria-label="Environment"><For each={environmentOptions()}>{(option) => <button type="button" role="option" aria-selected={environment() === option.value} onClick={() => selectEnvironment(option.value)}><span>{option.label}</span><Show when={environment() === option.value}><Icon name="check" size={12} /></Show></button>}</For></div></Show>
 </div>
        <IconButton label="Command palette" icon="search" onClick={() => setPaletteOpen(true)} />
        <IconButton label="Settings" icon="settings" onClick={() => setSettingsOpen(true)} />
      </div>
    </header>
    <Show when={error()}><div class="http-error" role="alert"><Icon name="close" size={14} />{error()}<button onClick={() => setError("")} aria-label="Dismiss error">×</button></div></Show>
    <main class="http-workspace">
      <aside class="http-sidebar">
        <div class="http-file-actions">
          <FilterInput value={filter()} onInput={setFilter} onSubmit={() => treeRef?.focus()} onEscape={() => { setFilter(""); treeRef?.focus(); }} placeholder="Filter files…" />
          <Button variant="ghost" size="sm" icon="plus" title="New HTTP file" aria-label="New HTTP file" onClick={() => setNewOpen(true)} />
          <Button variant="ghost" size="sm" icon={flat() ? "folder" : "list"} title={flat() ? "Show folder tree" : "Show flat file list"} aria-label={flat() ? "Show folder tree" : "Show flat file list"} aria-pressed={flat()} onClick={() => setFlat(!flat())} />
        </div>
        <div class="http-file-scroll"><WorkspaceFileTree ref={(element) => { treeRef = element; }} nodes={nodes()} filter={filter()} flat={flat()} selectedId={selectedId()} resetKey={root()} onSelect={(node) => { setSelectedId(node.id); setScope("tree"); }} onActivate={(node) => void openFile(node)} /></div>
        <div class="http-sidebar-footer"><span>{httpFiles().length} requests</span><Kbd keys="⌘1" size="sm" /></div>
      </aside>
      <section class="http-editor-pane" onFocusIn={() => setScope("editor")}>
        <ContextTabs class="http-tabs" label="HTTP files" active={activeId()} tabs={tabs().map((tab) => ({ id: tab.id, label: tab.path.split("/").pop() ?? tab.path, icon: "file", dirty: tab.content !== tab.savedContent }))} onChange={setActiveId} onClose={closeTab} showClose />
        <Show when={active()} fallback={<EmptyState title="Open an HTTP file" description="Choose a request from the project tree or create a new one." />}>
          <div class="http-request-toolbar"><Badge variant="primary">{requestMethod(active()!.content)}</Badge><span class="http-request-path">{active()!.path}</span><span class="http-toolbar-spacer" /><Button size="sm" variant="ghost" onClick={() => void save()}><Icon name="check" size={14} />Save <Kbd keys="⌘S" size="sm" /></Button><Button size="sm" onClick={() => void send()} disabled={loading()}><Show when={loading()} fallback={<Icon name="play" size={14} />}><Spinner size={12} /></Show>Send <Kbd keys="⌘↵" size="sm" /></Button></div>
          <div class="http-monaco" data-cursor-line={cursorLine()}><MonacoEditor value={active()!.content} language="http" languageLoader={loadHttpLanguage} configure={({ monaco, editor }) => { const providers = configureHttpIntellisense(monaco, editor, variables); refreshHttpIntellisense = providers.refresh; return providers; }} vimEnabled={vimEnabled()} onCursor={(line) => setCursorLine(line)} onChange={updateContent} onKeyDown={handleTabKey} onPaneNavigate={navigatePane} onModeChange={setVimMode} ref={(handle) => { editorHandle = handle; }} /></div>
        </Show>
      </section>
      <section class="http-response-pane" onFocusIn={() => setScope("response")}>
        <div class="http-response-heading"><span>RESPONSE</span><span class="http-toolbar-spacer" /><IconButton label="Request history" icon="history" onClick={() => setHistoryOpen(true)} /><Show when={active()?.response}><Badge variant={active()!.response!.status < 400 ? "success" : "error"}>{active()!.response!.status} {active()!.response!.statusText}</Badge><span class="http-response-time">{active()!.response!.elapsedMs} ms</span></Show></div>
        <div class="http-response-actions" role="group" aria-label="Response sections"><For each={["Body", "Headers", "Timing"] as const}>{(tab) => <Button size="sm" variant={responseTab() === tab ? "primary" : "secondary"} onClick={() => setResponseTab(tab)}>{tab}</Button>}</For></div>
        <div class="http-response-content" ref={responseRef} tabindex={-1} aria-label="Response preview">
          <Show when={active()?.response} fallback={<EmptyState title="No response yet" description="Send a request to inspect its response." />}>
            <Show when={responseTab() === "Body"}><MonacoEditor value={responseText(active()!.response)} language={responseJson(active()!.response) ? "json" : "plaintext"} languageLoader={responseJson(active()!.response) ? () => import("monaco-editor/esm/vs/language/json/monaco.contribution.js") : undefined} vimEnabled={vimEnabled()} vimClipboard={true} readOnly={true} ariaLabel="Response body" onChange={() => {}} onFocus={() => setScope("response")} onKeyDown={handleTabKey} onPaneNavigate={navigatePane} onModeChange={setVimMode} /></Show>
            <Show when={responseTab() === "Headers"}><pre class="http-response-text">{Object.entries(active()!.response!.headers).map(([key, value]) => `${key}: ${value}`).join("\n")}</pre></Show>
            <Show when={responseTab() === "Timing"}><div class="http-timing"><strong>Total request time</strong><span>{active()!.response!.elapsedMs} ms</span></div></Show>
          </Show>
        </div>
      </section>
    </main>
    <StatusBar mode={vimMode()} position={active()?.path ?? "No file"} hints={[{ keys: "⌘↵", label: "send" }, { keys: "⌘S", label: "save" }, { keys: "⌃H/⌃L", label: "panes" }, { keys: "⇧H/⇧L", label: "tabs" }, { keys: "v y", label: "copy" }, { keys: "⌘,", label: "settings" }, { keys: "?", label: "help" }]} right={<span>{environment()}</span>} />
    <CommandPalette open={paletteOpen()} onClose={() => setPaletteOpen(false)} items={paletteItems()} scopes={[{ id: "all", label: "All" }, { id: "action", label: "Actions" }]} title="Quak HTTP commands" />
    <KeybindSheet open={helpOpen()} onClose={() => setHelpOpen(false)} commands={() => HTTP_COMMANDS.map(({ id, title, group, keys }) => ({ id, title, group, keys }))} run={(id) => runCommand(id)} groups={["Navigation", "Requests", "Editing", "Global"]} />
    <Modal open={historyOpen()} onClose={() => setHistoryOpen(false)} title="Request history" width={680}><div class="http-history-list"><Show when={history().length} fallback={<EmptyState title="No responses yet" description="Send a request to save its response here." />}><For each={history()}>{(entry) => <button type="button" class="http-history-row" onClick={() => restoreHistory(entry)}><span class="http-history-method">{entry.request.method}</span><span class="http-history-url">{entry.request.url}</span><span class="http-history-status">{entry.response.status}</span><span class="http-history-time">{entry.response.elapsedMs} ms</span></button>}</For></Show></div></Modal>
 <Modal open={settingsOpen()} onClose={() => setSettingsOpen(false)} title="Settings" width={560}><div class="http-settings"><AppearanceSettings value={appearance.settings()} resolved={appearance.resolved()} onChange={(patch) => appearance.update(patch)} /><label class="http-vim-setting"><input type="checkbox" checked={vimEnabled()} onChange={(event) => setVimEnabled(event.currentTarget.checked)} /> Enable Vim keybindings</label></div></Modal>
    <Modal open={newOpen()} onClose={() => setNewOpen(false)} title="New project file" width={520}><form class="http-new-form" onSubmit={(event) => { event.preventDefault(); void createFile(); }}><label>File path<input autofocus value={newPath()} onInput={(event) => setNewPath(event.currentTarget.value)} placeholder="requests/example.http" /></label><p>Use a .http or .rest request, .env, or environments/*.json file. Parent folders are created automatically.</p><Button type="submit">Create file</Button></form></Modal>
  </div>;
}

function flatten(nodes: WorkspaceNode[]): WorkspaceNode[] {
  return nodes.flatMap((node) => [node, ...flatten(node.children ?? [])]);
}

function responseJson(response?: HttpResponse) {
  if (!response) return null;
  try { return JSON.parse(response.body); } catch { return null; }
}

function responseText(response?: HttpResponse) {
 const value = responseJson(response);
 return value === null ? response?.body ?? "" : JSON.stringify(value, null, 2);
}

function requestMethod(content: string) {
  return content.split("\n").find((line) => line.trim() && !line.startsWith("#"))?.trim().split(/\s+/)[0]?.toUpperCase() ?? "HTTP";
}
