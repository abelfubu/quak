import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import {
  Badge, Button, CommandPalette, EmptyState, FilterInput, Icon, QuakLogo,
  Input, Modal, Spinner, ContextTabs, applyAppearance, type CommandPaletteItem,
} from "@quak/ui";
import { ReviewFileTree } from "@quak/review-ui";
import type { ReviewSession } from "@quak/review-core";
import { DiffViewer } from "./components/DiffViewer";
import { useReviewWorkspace } from "./stores/review";

const SCOPES = [
  { id: "all", label: "All" }, { id: "review", label: "Review" },
  { id: "diff", label: "Diff" }, { id: "layout", label: "Layout" },
];
const HELP = [
  ["j / k / ↑ / ↓", "Move through diff lines"], ["Shift+j / Shift+k", "Extend line selection"],
  ["gg / G", "Go to first / last diff line"], ["v", "Start / stop visual selection"],
  ["h / l", "Collapse / expand files"], ["x", "Toggle viewed"], ["s", "Split / unified"],
  ["f", "Toggle file tree"], ["i", "Toggle inspector"],
  ["c", "Comment on selected line or range"], ["Escape", "Cancel comment / clear selection"],
  ["Ctrl+J / Ctrl+K", "Scroll diff"], ["Cmd+P", "Command palette"],
];

function sourceLabel(session: ReviewSession | undefined): string {
  if (!session) return "";
  return session.source.kind === "github"
    ? `${session.source.repo}#${session.source.pullRequest}`
    : session.source.reviewId;
}

export default function App() {
  applyAppearance({ appearance: "dark", theme: "github" });
  const ws = useReviewWorkspace();
  const [openDialog, setOpenDialog] = createSignal(true);
  const [sourceInput, setSourceInput] = createSignal("");
  const [sourceError, setSourceError] = createSignal("");
  const [palette, setPalette] = createSignal(false);
  const [help, setHelp] = createSignal(false);
  const [filePane, setFilePane] = createSignal(true);
  const [visualMode, setVisualMode] = createSignal(false);
  let gPending = false;
  let gTimer: ReturnType<typeof setTimeout> | undefined;
  let tree: HTMLDivElement | undefined;
  let filter: HTMLInputElement | undefined;
  let diff: HTMLDivElement | undefined;
  let deepLinkQueue = Promise.resolve();

  const active = () => ws.active();
  const pendingCount = () => active()?.comments.length ?? 0;
  const fileComments = createMemo(() => active()?.comments.filter((comment) => comment.path === active()?.selectedPath) ?? []);

  const viewedCount = createMemo(() => {
    const tab = active();
    return tab ? [...tab.viewed].filter((id) => tab.session?.files.some((file) => file.path === id)).length : 0;
  });

  const commands = createMemo<CommandPaletteItem[]>(() => [
    { id: "open", scope: "review", icon: "pullRequest", title: "Open GitHub pull request", meta: "GitHub", keys: "Cmd+O", run: () => { setOpenDialog(true); } },
    { id: "files", scope: "layout", icon: "list", title: "Toggle file tree", meta: "Layout", keys: "f", run: () => { setFilePane((value) => !value); } },
    { id: "inspector", scope: "layout", icon: "view", title: "Toggle inspector", meta: "Layout", keys: "i", run: () => { ws.toggleInspector(); } },
    { id: "split", scope: "diff", icon: "columns", title: "Switch split / unified diff", meta: "Diff", keys: "s", run: () => ws.setMode(ws.active()?.mode === "split" ? "unified" : "split") },
    { id: "whitespace", scope: "diff", icon: "code", title: "Toggle whitespace changes", meta: "Diff", run: ws.toggleWhitespace },
    { id: "viewed", scope: "review", icon: "checkCircle", title: "Toggle viewed file", meta: "Review", keys: "x", run: () => ws.toggleViewed() },
    { id: "comment", scope: "review", icon: "comment", title: "Comment on selected line or range", meta: "Review", keys: "c", disabled: !active()?.selectedLine, run: () => { setVisualMode(false); ws.startComment(); } },
    { id: "submit", scope: "review", icon: "check", title: `Submit review (${pendingCount()} pending)`, meta: "Review", disabled: true, run: () => {} },
  ]);

  async function openReview() {
    setSourceError("");
    const match = /^(?:https?:\/\/github\.com\/)?([^/\s]+\/[^/\s]+?)(?:\/pull\/)?[#/](\d+)\/?$/.exec(sourceInput().trim());
    if (!match) { setSourceError("Enter owner/repo#123 or a GitHub pull request URL."); return; }
    try { await ws.openGithub(match[1], Number(match[2])); setSourceInput(""); if (ws.active()?.status === "ready") setOpenDialog(false); else setSourceError(ws.active()?.error ?? "Review failed to load"); }
    catch (error) { setSourceError(error instanceof Error ? error.message : String(error)); }
  }
  function scrollDiff(delta: number) { diff?.scrollBy({ top: delta, behavior: "instant" }); }
  function navigateDiffTo(index: number, extend: boolean) {
    const path = active()?.selectedPath;
    if (!diff || !path) return;
    const rows = [...diff.querySelectorAll<HTMLElement>(".diff-row")];
    if (!rows.length) return;
    const selected = active()?.selectedLine;
    const next = Math.max(0, Math.min(rows.length - 1, index));
    const buttons = [...rows[next].querySelectorAll<HTMLButtonElement>("button.diff-line-number")];
    const button = buttons.find((item) => item.dataset.side === selected?.side) ?? buttons.at(-1);
    if (!button) return;
    const side = button.dataset.side as "LEFT" | "RIGHT";
    ws.selectLine({ path, side, line: Number(button.dataset.line) }, extend);
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: "nearest" });
  }
  function navigateDiff(delta: number, extend: boolean) {
    if (!diff) return;
    const rows = [...diff.querySelectorAll<HTMLElement>(".diff-row")];
    const selected = active()?.selectedLine;
    const current = selected ? rows.findIndex((row) =>
      [...row.querySelectorAll<HTMLButtonElement>("button.diff-line-number")].some((button) =>
        button.dataset.side === selected.side && Number(button.dataset.line) === selected.line),
    ) : -1;
    navigateDiffTo(current < 0 ? (delta > 0 ? 0 : rows.length - 1) : current + delta, extend);
  }
  function clearGPending() {
    gPending = false;
    if (gTimer) clearTimeout(gTimer);
    gTimer = undefined;
  }
  function focusDiffSelection() {
    const selected = active()?.selectedLine;
    queueMicrotask(() => {
      const button = selected ? diff?.querySelector<HTMLButtonElement>(`button.diff-line-number[data-side="${selected.side}"][data-line="${selected.line}"]`) : null;
      (button ?? diff)?.focus({ preventScroll: true });
    });
  }
  function saveComment() { setVisualMode(false); ws.saveComment(); focusDiffSelection(); }
  function cancelComment() { setVisualMode(false); ws.cancelComment(); focusDiffSelection(); }
  function selectReviewFile(path: string) { setVisualMode(false); ws.selectFile(path); }
  function onKeyDown(event: KeyboardEvent) {
    if (document.querySelector(".modal-backdrop")) return;
    const key = event.key.toLowerCase();
    const mod = event.metaKey || event.ctrlKey;
    const typing = event.target instanceof HTMLElement && !!event.target.closest("input,textarea,[contenteditable=true]");
    if (mod && key === "p") { event.preventDefault(); setPalette(true); return; }
    if (mod && key === "o") { event.preventDefault(); setOpenDialog(true); return; }
    if (event.ctrlKey && key === "h") { event.preventDefault(); tree?.focus(); return; }
    if (event.ctrlKey && key === "l") { event.preventDefault(); diff?.focus(); return; }
    if (event.ctrlKey && key === "j") { event.preventDefault(); scrollDiff(48); return; }
    if (event.ctrlKey && key === "k") { event.preventDefault(); scrollDiff(-48); return; }
    if (typing || mod || event.altKey) return;
    const diffFocused = event.target instanceof HTMLElement && !!event.target.closest(".review-diff-focus");
    if (gPending && key !== "g") clearGPending();
    if (diffFocused && key === "g") {
      event.preventDefault();
      if (event.shiftKey) {
        clearGPending();
        navigateDiffTo(Number.POSITIVE_INFINITY, visualMode());
      } else if (gPending) {
        clearGPending();
        navigateDiffTo(0, visualMode());
      } else {
        gPending = true;
        gTimer = setTimeout(clearGPending, 700);
      }
      return;
    }
    if (diffFocused && ["j", "k", "arrowdown", "arrowup"].includes(key)) {
      event.preventDefault();
      navigateDiff(key === "j" || key === "arrowdown" ? 1 : -1, event.shiftKey || visualMode());
      return;
    }
    if (key === "escape") {
      if (active()?.commentTarget) cancelComment();
      else if (active()?.selectedLine || visualMode()) { setVisualMode(false); ws.clearLineSelection(); }
      return;
    }
    if (key === "/") { event.preventDefault(); filter?.focus(); }
    else if (key === "f") { event.preventDefault(); setFilePane((value) => !value); }
    else if (key === "i") { event.preventDefault(); ws.toggleInspector(); }
    else if (key === "s") { event.preventDefault(); ws.setMode(ws.active()?.mode === "split" ? "unified" : "split"); }
    else if (key === "c") { event.preventDefault(); setVisualMode(false); ws.startComment(); }
    else if (key === "v" && diffFocused) {
      event.preventDefault();
      if (visualMode()) setVisualMode(false);
      else {
        if (!active()?.selectedLine) navigateDiffTo(0, false);
        setVisualMode(true);
      }
    }
    else if (key === "x") { event.preventDefault(); ws.toggleViewed(); }
    else if (key === "?") { event.preventDefault(); setHelp(true); }
  }

  function queueDeepLink(raw: string) {
    deepLinkQueue = deepLinkQueue.then(async () => {
      try {
        await ws.openDeepLink(raw);
        if (ws.active()?.status === "ready") {
          setSourceError("");
          setOpenDialog(false);
        } else {
          setSourceError(ws.active()?.error ?? "Review failed to load");
          setOpenDialog(true);
        }
      } catch (error) {
        setSourceError(error instanceof Error ? error.message : String(error));
        setOpenDialog(true);
      }
    });
  }

  onMount(() => {
    window.addEventListener("keydown", onKeyDown, true);
    let unlisten: (() => void) | undefined;
    let disposed = false;
    if ("__TAURI_INTERNALS__" in window) {
      void (async () => {
        const { getCurrent, onOpenUrl } = await import("@tauri-apps/plugin-deep-link");
        if (disposed) return;
        unlisten = await onOpenUrl((urls) => urls.forEach(queueDeepLink));
        if (disposed) { unlisten(); return; }
        const initial = await getCurrent();
        initial?.forEach(queueDeepLink);
      })().catch((error: unknown) => {
        setSourceError(`Deep link setup: ${String(error)}`);
        setOpenDialog(true);
      });
    }
    onCleanup(() => {
      disposed = true;
      clearGPending();
      window.removeEventListener("keydown", onKeyDown, true);
      unlisten?.();
    });
  });

  return (
    <main class="review-app">
      <header class="review-header" data-tauri-drag-region>
        <div class="review-brand"><QuakLogo class="review-wordmark" /><Icon name="pullRequest" size={18} /><span>review</span></div>
        <ContextTabs
          class="review-tabs"
          label="Open reviews"
          tabs={ws.state.tabs.map((tab) => ({
            id: tab.id,
            label: tab.session ? sourceLabel(tab.session) : tab.status === "loading" ? "Loading review…" : "Review error",
            icon: tab.session?.source.kind === "agent" ? "terminal" : "pullRequest",
            badge: tab.status === "loading" ? "Loading" : tab.status === "error" ? "Error" : "Pending",
            tone: tab.status === "error" ? "danger" : "pending",
          }))}
          active={ws.state.activeId}
          onChange={(id) => { setVisualMode(false); ws.activate(id); }}
          onClose={(id) => { setVisualMode(false); ws.close(id); }}
        />
        <Button variant="ghost" size="sm" onClick={() => setOpenDialog(true)}><Icon name="plus" size={14} /> Open review <kbd>Cmd+O</kbd></Button>
      </header>

      <Show when={active()} fallback={<div class="review-empty"><EmptyState title="No review open" description="Open a GitHub pull request or use a review deep link." icon="pullRequest" /></div>}>
        {(tab) => (
          <>
            <div class="review-source-strip">
              <Badge variant="primary"><Icon name={tab().session?.source.kind === "agent" ? "terminal" : "pullRequest"} size={11} /> {tab().session?.source.kind === "agent" ? "Agent" : "GitHub"}</Badge>
              <span class="review-source-label">{sourceLabel(tab().session)}</span>
              <span class="review-branch">{tab().session?.title}</span>
              <span class="review-changes">{tab().session ? `+${tab().session!.files.reduce((n, file) => n + file.additions, 0)} -${tab().session!.files.reduce((n, file) => n + file.deletions, 0)}` : ""}</span>
              <Button variant="ghost" size="sm" onClick={ws.toggleInspector}><Icon name="comment" size={13} /> Review summary ({pendingCount()}) <kbd>i</kbd></Button>
              <Button variant="secondary" size="sm" onClick={() => setHelp(false)} disabled>Submit review ({pendingCount()}) <kbd>Shift+Return</kbd></Button>
            </div>
            <Show when={tab().status === "loading"}><div class="review-loading"><Spinner label="Loading review…" /></div></Show>
            <Show when={tab().status === "error"}><div class="review-empty"><EmptyState title="Review failed to load" description={tab().error ?? "Unknown error"} icon="warning" /></div></Show>
            <Show when={tab().status === "ready" && tab().session}>
              <div class={`review-workspace ${!filePane() ? "no-files" : ""} ${!tab().inspector ? "no-inspector" : ""}`}>
                <Show when={filePane()}>
                  <aside class="review-files">
                    <FilterInput value={tab().filter} onInput={ws.setFilter} onSubmit={() => tree?.focus()} onEscape={() => { ws.setFilter(""); tree?.focus(); }} placeholder="Filter files…" ref={(element) => { filter = element; }} />
                    <div class="review-files-meta"><span>Reviewed {viewedCount()}/{tab().session?.files.length}</span><span>{viewedCount()}/{tab().session?.files.length} ✓</span></div>
                    <div class="review-file-scroll"><ReviewFileTree reviewId={tab().id} files={tab().session?.files ?? []} filter={tab().filter} selectedPath={tab().selectedPath} expandedIds={tab().expanded} onExpandedChange={(ids) => ws.setExpanded(new Set(ids))} onSelectFile={(file) => selectReviewFile(file.path)} onActivateFile={(file) => selectReviewFile(file.path)} ref={(element) => { tree = element; }} /></div>
                  </aside>
                </Show>
                <div class="review-diff-focus" ref={diff} tabIndex={-1} aria-label="Diff viewer">
                  <DiffViewer theme="dark" visualMode={visualMode()} onSaveComment={saveComment} onCancelComment={cancelComment} />
                </div>
                <Show when={tab().inspector}>
                  <aside class="review-inspector" aria-label="Review inspector">
                    <header>Review <button aria-label="Close inspector" onClick={ws.toggleInspector}><Icon name="close" size={14} /></button></header>
                    <div class="review-file-info"><Icon name="file" size={14} /><code>{tab().selectedPath?.split("/").pop()}</code><Badge variant="primary">{tab().session!.files.find((file) => file.path === tab().selectedPath)?.status === "renamed" ? "R" : "M"}</Badge></div>
                    <div class="review-file-stats"><span><i class="add" /> +{tab().session!.files.find((file) => file.path === tab().selectedPath)?.additions}</span><span><i class="delete" /> -{tab().session!.files.find((file) => file.path === tab().selectedPath)?.deletions}</span><span><Icon name="comment" size={12} /> {fileComments().length}</span><span><Icon name="view" size={12} /> 1</span></div>
                    <section class="review-pending"><span>Pending review</span><span>{pendingCount()} comments</span><p>Drafts are saved on this device. GitHub submission is not connected yet.</p><Button variant="secondary" size="sm" disabled>Submit review</Button></section>
                  </aside>
                </Show>
              </div>
            </Show>
          </>
        )}
      </Show>

      <Modal open={openDialog()} title="Open GitHub pull request" width={420} onClose={() => { if (ws.state.tabs.length) setOpenDialog(false); }}>
        <form class="review-open-form" onSubmit={(event) => { event.preventDefault(); void openReview(); }}>
          <p>Load a real pull request through the authenticated gh CLI.</p>
          <Input label="Pull request" placeholder="owner/repo#123" value={sourceInput()} onInput={(event) => setSourceInput(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void openReview(); } }} autofocus />
          <Show when={sourceError()}><p role="alert">{sourceError()}</p></Show>
          <Button type="submit" variant="primary" disabled={ws.state.tabs.some((tab) => tab.status === "loading")}>Open review</Button>
        </form>
      </Modal>
      <CommandPalette open={palette()} items={commands()} scopes={SCOPES} onClose={() => setPalette(false)} title="Command Palette" placeholder="Search commands…" variant="gh" />
      <Modal open={help()} title="Review keyboard shortcuts" width={520} onClose={() => setHelp(false)}>
        <div class="review-help"><For each={HELP}>{([keys, label]) => <div><kbd>{keys}</kbd><span>{label}</span></div>}</For></div>
      </Modal>
    </main>
  );
}
