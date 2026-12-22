import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import {
  Badge, Button, CommandPalette, ConfirmModal, EmptyState, FilterInput, Icon, QuakLogo, startWindowDrag,
  Input, Modal, Select, Spinner, Textarea, ContextTabs, IconButton, Kbd, ProductLabel, UpdateNotice, betaChannelVersion, type CommandPaletteItem,
} from "@quak/ui";
import { ReviewFileTree } from "@quak/review-ui";
import { commentAnchorIncludes, type ReviewComment, type ReviewEvent, type ReviewSession } from "@quak/review-core";
import { DiffViewer, InlineCommentThread, type DiffViewerHandle } from "./components/DiffViewer";
import { ReviewStatusBar } from "./components/ReviewStatusBar";
import { ReviewSettingsModal } from "./components/ReviewSettingsModal";
import { createReviewAppearance } from "./appearance";
import { getVersion } from "@tauri-apps/api/app";
import { canManageReviewComment, useReviewWorkspace, type ReviewTab } from "./stores/review";

const SCOPES = [
  { id: "all", label: "All" }, { id: "review", label: "Review" },
  { id: "diff", label: "Diff" }, { id: "layout", label: "Layout" },
];
const HELP = [
  ["j / k / ↑ / ↓", "Move through diff lines"], ["Shift+j / Shift+k", "Extend line selection"],
  ["gg / G", "Go to first / last diff line"], ["v", "Start / stop visual selection"],
  ["h / l", "Switch old / new diff side"], ["Shift+H / Shift+L", "Previous / next review tab"], ["x", "Toggle viewed"], ["s", "Split / unified"],
  ["f", "Toggle file tree"], ["t", "Flat / folder file list"], ["i", "Toggle inspector"],
  ["c", "Comment on selected line or range"], ["Shift+C", "Go to comment"], ["Shift+P", "Review pending comments"], ["Shift+Enter", "Submit review"], ["e", "Edit pending comment"], ["r", "Reply to focused thread"],
  ["Shift+Backspace", "Delete pending comment"], ["Escape", "Cancel comment / clear selection"],
  ["Ctrl+J / Ctrl+K", "Scroll diff"], ["Enter", "Open file and focus diff"], ["Shift+J / Shift+K", "Next / previous file"], ["r / Shift+R", "Reply to thread / refresh review"], ["Cmd+W", "Close review tab"], ["Cmd+,", "Appearance settings"], ["Cmd+P", "Command palette"],
];

function tabTitle(session: ReviewSession | undefined): string {
  if (!session) return "";
  return session.source.kind === "github" ? `#${session.source.pullRequest} · ${session.title}` : session.title;
}

function sourceLabel(session: ReviewSession | undefined): string {
  if (!session) return "";
  return session.source.kind === "github"
    ? `${session.source.repo}#${session.source.pullRequest}`
    : session.source.reviewId;
}

function hasUnsavedReview(tab: ReviewTab) {
  return tab.comments.length > 0 ||
    Boolean(tab.commentTarget && tab.commentBody.trim()) ||
    Boolean(tab.replyingThreadId && tab.replyBody.trim());
}

export default function App() {
  const appearance = createReviewAppearance();
  const ws = useReviewWorkspace();
  const [openDialog, setOpenDialog] = createSignal(false);
  const [appVersion, setAppVersion] = createSignal("0.1.0-beta.0");
  const [sourceInput, setSourceInput] = createSignal("");
  const [sourceError, setSourceError] = createSignal("");
  const flatFiles = () => active()?.flatFiles ?? false;
  const setFlatFiles = (update: (current: boolean) => boolean) => ws.setFlatFiles(update(flatFiles()));
  const [palette, setPalette] = createSignal(false);
  const [help, setHelp] = createSignal(false);
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [submitOpen, setSubmitOpen] = createSignal(false);
  const [closeReviewId, setCloseReviewId] = createSignal<string | null>(null);
  const [commentToDelete, setCommentToDelete] = createSignal<string | null>(null);
  const [reviewBody, setReviewBody] = createSignal("");
  const [reviewEvent, setReviewEvent] = createSignal<ReviewEvent>("comment");
  const [filePane, setFilePane] = createSignal(true);
  const [visualMode, setVisualMode] = createSignal(false);
  const [pendingChord, setPendingChord] = createSignal(false);
  let gPending = false;
  let gTimer: ReturnType<typeof setTimeout> | undefined;
  let tree: HTMLDivElement | undefined;
  let filter: HTMLInputElement | undefined;
  let diff: HTMLDivElement | undefined;
  let diffViewer: DiffViewerHandle | undefined;
  let pendingReview: HTMLElement | undefined;
  let agentRefreshTimer: number | undefined;
  let deepLinkQueue = Promise.resolve();
  let sidebarResize: { pointerId: number; startX: number; startWidth: number } | undefined;

  const active = () => ws.active();
  const pendingCount = () => active()?.comments.length ?? 0;
  const staleCount = () => active()?.comments.filter((comment) => comment.stale).length ?? 0;
  const isAgent = () => active()?.session?.source.kind === "agent";
  const reviewOptions = createMemo(() => {
    const capabilities = active()?.session?.capabilities;
    return [
      { value: "comment", label: "Comment" },
      ...(capabilities?.approve ? [{ value: "approve", label: "Approve" }] : []),
      ...(capabilities?.requestChanges ? [{ value: "request-changes", label: "Request changes" }] : []),
    ];
  });
  const allComments = createMemo(() => {
    const tab = active();
    const submitted = tab?.threads.length ? tab.threads.flatMap((thread) => thread.comments) : (tab?.session?.comments ?? []);
    return [...submitted, ...(tab?.comments ?? [])];
  });
  const fileComments = createMemo(() => allComments().filter((comment) => comment.path === active()?.selectedPath));
  createEffect(() => {
    if (ws.active()?.status === "ready") {
      setSourceError("");
      setOpenDialog(false);
    }
  });

  const viewedCount = createMemo(() => {
    const tab = active();
    return tab ? [...tab.viewed].filter((id) => tab.session?.files.some((file) => file.path === id)).length : 0;
  });
  const vimMode = () => active()?.commentTarget ? "insert" : visualMode() ? "visual" : "normal";
  const reviewPosition = () => {
    const selected = active()?.selectedLine;
    if (!selected) return active()?.selectedPath ?? "No review open";
    const side = selected.side === "RIGHT" ? "+" : "-";
    return `${selected.side} · ${side}${selected.startLine ? `${selected.startLine}–` : ""}${selected.line}`;
  };

  function requestCloseReview(id: string) {
    const tab = ws.state.tabs.find((item) => item.id === id);
    if (!tab) return;
    if (hasUnsavedReview(tab)) setCloseReviewId(id);
    else closeReviewNow(id);
  }
  function closeReviewNow(id: string) {
    ws.close(id);
    setCloseReviewId(null);
  }

  function startSidebarResize(event: PointerEvent) {
    if (event.button !== 0) return;
    const element = event.currentTarget as HTMLElement;
    sidebarResize = { pointerId: event.pointerId, startX: event.clientX, startWidth: ws.state.fileSidebarWidth };
    element.setPointerCapture(event.pointerId);
    event.preventDefault();
  }
  function moveSidebarResize(event: PointerEvent) {
    if (!sidebarResize || sidebarResize.pointerId !== event.pointerId) return;
    ws.setFileSidebarWidth(sidebarResize.startWidth + event.clientX - sidebarResize.startX);
  }
  function stopSidebarResize(event: PointerEvent) {
    if (!sidebarResize || sidebarResize.pointerId !== event.pointerId) return;
    const element = event.currentTarget as HTMLElement;
    if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
    sidebarResize = undefined;
  }
  function resizeSidebarWithKeyboard(event: KeyboardEvent) {
    let width: number | undefined;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      width = ws.state.fileSidebarWidth + (event.key === "ArrowRight" ? 1 : -1) * (event.shiftKey ? 48 : 16);
    } else if (event.key === "Home") width = 200;
    else if (event.key === "End") width = 560;
    if (width === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    ws.setFileSidebarWidth(width);
  }

  const commands = createMemo<CommandPaletteItem[]>(() => [
    { id: "open", scope: "review", icon: "pullRequest", title: "Open GitHub pull request", meta: "GitHub", keys: "Cmd+O", run: () => { setOpenDialog(true); } },
    { id: "files", scope: "layout", icon: "list", title: "Toggle file tree", meta: "Layout", keys: "f", run: () => { setFilePane((value) => !value); } },
    { id: "flat-files", scope: "layout", icon: "file", title: "Toggle flat file list", meta: "Layout", keys: "t", run: () => { setFlatFiles((value) => !value); } },
    { id: "inspector", scope: "layout", icon: "view", title: "Toggle inspector", meta: "Layout", keys: "i", run: () => toggleInspector() },
    { id: "go-comment", scope: "review", icon: "comment", title: "Go to comment", meta: "Review", keys: "Shift+C", disabled: fileComments().length === 0, run: () => goToComment() },
    { id: "review-pending", scope: "review", icon: "check", title: "Review pending comments", meta: "Review", keys: "Shift+P", disabled: pendingCount() === 0, run: () => reviewPendingComments() },
    { id: "refresh", scope: "review", icon: "refresh", title: "Refresh active review", meta: "Review", keys: "r / Shift+R", disabled: active()?.status !== "ready" || active()?.refreshing, run: () => { void ws.refreshActive(); } },
    { id: "split", scope: "diff", icon: "columns", title: "Switch split / unified diff", meta: "Diff", keys: "s", run: toggleDiffMode },
    { id: "whitespace", scope: "diff", icon: "code", title: "Toggle whitespace changes", meta: "Diff", run: ws.toggleWhitespace },
    { id: "viewed", scope: "review", icon: "checkCircle", title: "Toggle viewed file", meta: "Review", keys: "x", run: () => ws.toggleViewed() },
    { id: "comment", scope: "review", icon: "comment", title: "Comment on selected line or range", meta: "Review", keys: "c", disabled: !active()?.selectedLine, run: () => { setVisualMode(false); ws.startComment(); } },
    { id: "edit-comment", scope: "review", icon: "edit", title: "Edit comment", meta: "Review", keys: "e", disabled: !commentForAction(), run: () => editCommentAction() },
    { id: "delete-comment", scope: "review", icon: "trash", title: "Delete comment", meta: "Review", keys: "Shift+Backspace", disabled: !commentForAction(), run: () => deleteCommentAction() },
    { id: "settings", scope: "layout", icon: "settings", title: "Appearance settings", meta: "Synced across Quak", keys: "Cmd+,", run: () => { setSettingsOpen(true); } },
    { id: "next-tab", scope: "review", icon: "view", title: "Next review tab", meta: "Review", keys: "Shift+L", disabled: ws.state.tabs.length < 2, run: () => activateRelativeTab(1) },
  { id: "previous-tab", scope: "review", icon: "view", title: "Previous review tab", meta: "Review", keys: "Shift+H", disabled: ws.state.tabs.length < 2, run: () => activateRelativeTab(-1) },
  { id: "submit", scope: "review", icon: "check", title: `Submit review (${pendingCount()} pending)`, meta: "Review", keys: "Shift+Return", disabled: active()?.status !== "ready" || active()?.submitting, run: () => openSubmitReview() },
  ]);

  function focusFileTree() {
    const previousFocus = document.activeElement;
    requestAnimationFrame(() => {
      const currentFocus = document.activeElement;
      if (currentFocus !== previousFocus && currentFocus !== document.body) return;
      if (!document.querySelector(".modal-backdrop")) tree?.focus();
    });
  }
  async function openReview() {
    setSourceError("");
    const match = /^(?:https?:\/\/github\.com\/)?([^/\s]+\/[^/\s]+?)(?:\/pull\/)?[#/](\d+)\/?$/.exec(sourceInput().trim());
    if (!match) { setSourceError("Enter owner/repo#123 or a GitHub pull request URL."); return; }
    try { await ws.openGithub(match[1], Number(match[2])); setSourceInput(""); if (ws.active()?.status === "ready") { setOpenDialog(false); focusFileTree(); } else setSourceError(ws.active()?.error ?? "Review failed to load"); }
    catch (error) { setSourceError(error instanceof Error ? error.message : String(error)); }
  }
  function scrollDiff(delta: number) { diff?.querySelector<HTMLElement>(".diff-rows")?.scrollBy({ top: delta, behavior: "instant" }); }
  function openSubmitReview() {
    if (isAgent()) setReviewEvent("comment");
    setSubmitOpen(true);
  }
  function goToComment() {
    const comment = commentForAction() ?? fileComments()[0];
    if (!comment) return;
    if (!active()?.inspector) ws.toggleInspector();
    ws.selectLine({ path: comment.path, side: comment.side, line: comment.line, startLine: comment.startLine, startSide: comment.startSide });
    const row = diffViewer?.rows().find((item) => comment.side === "LEFT" ? item.leftLine === comment.line : item.rightLine === comment.line);
    if (row) diffViewer?.focusRow(row.id, comment.side);
    const focusComment = (remaining: number) => {
      const element = document.querySelector<HTMLElement>(`[data-comment-id="${comment.id}"]`);
      if (element) { element.focus({ preventScroll: true }); return; }
      if (remaining <= 0) return;
      requestAnimationFrame(() => focusComment(remaining - 1));
    };
    requestAnimationFrame(() => focusComment(12));
  }
  function reviewPendingComments() {
    if (!pendingCount()) return;
    if (!active()?.inspector) ws.toggleInspector();
    queueMicrotask(() => {
      pendingReview?.scrollIntoView({ block: "nearest", behavior: "instant" });
      pendingReview?.focus({ preventScroll: true });
    });
  }
  async function submitReview() {
    if (await ws.submitReview(reviewBody(), reviewEvent())) {
      setSubmitOpen(false);
      setReviewBody("");
      setReviewEvent("comment");
    }
  }
  function navigateDiffTo(index: number, extend: boolean, preferredSide?: "LEFT" | "RIGHT") {
    const path = active()?.selectedPath;
    if (!diff || !path) return;
    const rows = diffViewer?.rows() ?? [];
    if (!rows.length) return;
    const selected = active()?.selectedLine;
    const next = Math.max(0, Math.min(rows.length - 1, index));
    const row = rows[next];
    const preferred = preferredSide ?? selected?.side;
    const side = preferred === "LEFT" && row.leftLine !== undefined ? "LEFT" : row.rightLine !== undefined ? "RIGHT" : "LEFT";
    const line = side === "LEFT" ? row.leftLine : row.rightLine;
    if (line === undefined) return;
    ws.selectLine({ path, side, line }, extend);
    diffViewer?.focusRow(row.id, side);
  }
  function switchDiffSide(side: "LEFT" | "RIGHT") {
    const selected = active()?.selectedLine;
    if (!selected) { navigateDiffTo(0, false, side); return; }
    const row = diffViewer?.rows().find((row) => selected.side === "LEFT" ? row.leftLine === selected.line : row.rightLine === selected.line);
    const line = side === "LEFT" ? row?.leftLine : row?.rightLine;
    if (!row || line === undefined) return;
    setVisualMode(false);
    ws.selectLine({ path: selected.path, side, line });
    diffViewer?.focusRow(row.id, side, revealActiveCode);
  }
  function navigateDiff(delta: number, extend: boolean) {
    if (!diff) return;
    const rows = diffViewer?.rows() ?? [];
    const selected = active()?.selectedLine;
    const current = selected ? rows.findIndex((row) => selected.side === "LEFT" ? row.leftLine === selected.line : row.rightLine === selected.line) : -1;
    navigateDiffTo(current < 0 ? (delta > 0 ? 0 : rows.length - 1) : current + delta, extend);
  }
  function clearGPending() {
    gPending = false;
    setPendingChord(false);
    if (gTimer) clearTimeout(gTimer);
    gTimer = undefined;
  }
  function toggleDiffMode() {
    ws.setMode(ws.active()?.mode === "split" ? "unified" : "split");
    focusDiffSelection();
  }
  function toggleInspector() {
    const restoreDiff = document.activeElement instanceof HTMLElement && !!document.activeElement.closest(".review-diff-focus");
    ws.toggleInspector();
    if (restoreDiff) focusDiffSelection();
  }

  function revealActiveCode() {
    if (!diff) return;
    const row = document.activeElement instanceof HTMLElement ? document.activeElement.closest(".diff-row") : null;
    const codes = row ? [...row.querySelectorAll<HTMLElement>(".diff-code")] : [];
    const code = ws.active()?.selectedLine?.side === "LEFT" ? codes[0] : codes.at(-1);
    if (!code) return;
    const gutter = row?.querySelector<HTMLElement>(".diff-line-number.selected");
    const bounds = diff.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(code);
    const content = range.getBoundingClientRect();
    range.detach();
    const left = Math.max(bounds.left + 8, (gutter?.getBoundingClientRect().right ?? bounds.left) + 12);
    const right = bounds.right - 16;
    let scrollLeft = diff.scrollLeft;
    if (content.right > right) scrollLeft += content.right - right;
    else if (content.left < left) scrollLeft -= left - content.left;
    if (scrollLeft !== diff.scrollLeft) diff.scrollTo({ left: Math.max(0, scrollLeft), behavior: "instant" });
  }

  function focusDiffSelection() {
    const selected = active()?.selectedLine;
    queueMicrotask(() => {
      const row = selected && diffViewer?.rows().find((item) => selected.side === "LEFT" ? item.leftLine === selected.line : item.rightLine === selected.line);
      if (row) diffViewer?.focusRow(row.id, selected?.side, revealActiveCode);
      else diff?.focus({ preventScroll: true });
    });
  }
  async function saveComment() {
    setVisualMode(false);
    const saved = await ws.saveComment();
    if (saved !== false) focusDiffSelection();
  }
  function commentForAction(): ReviewComment | undefined {
    const tab = active();
    const comments = [...(tab?.session?.comments ?? []), ...(tab?.comments ?? [])].filter((comment) => canManageReviewComment(tab, comment));
    const focusedId = document.activeElement instanceof HTMLElement
      ? document.activeElement.closest(".review-comment")?.getAttribute("data-comment-id")
      : null;
    const focused = comments.find((comment) => comment.id === focusedId);
    if (focused) return focused;
    const selected = active()?.selectedLine;
    if (!selected) return undefined;
    return comments.filter((comment) => commentAnchorIncludes(comment, selected.path, selected.side, selected.line)).at(-1);
  }
  function editCommentAction() {
    const comment = commentForAction();
    if (comment) { setVisualMode(false); ws.editComment(comment.id); }
  }
  function deleteCommentAction() {
    const comment = commentForAction();
    if (!comment) return;
    if (comment.state === "pending") { ws.deleteComment(comment.id); focusDiffSelection(); }
    else setCommentToDelete(comment.id);
  }
  async function confirmDeleteSubmittedComment() {
    const id = commentToDelete();
    if (!id) return;
    if (await ws.deleteSubmittedComment(id)) setCommentToDelete(null);
  }
  function cancelComment() { setVisualMode(false); ws.cancelComment(); focusDiffSelection(); }
  function selectReviewFile(path: string) { setVisualMode(false); ws.selectFile(path); }
  function activateReviewFile(path: string) {
    selectReviewFile(path);
    diff?.focus({ preventScroll: true });
    focusDiffSelection();
  }
  function activateRelativeFile(delta: number) {
    const files = active()?.session?.files ?? [];
    if (files.length < 2) return;
    const current = Math.max(0, files.findIndex((file) => file.path === active()?.selectedPath));
    const next = files[(current + delta + files.length) % files.length];
    activateReviewFile(next.path);
  }
  function activateRelativeTab(delta: number) {
    const tabs = ws.state.tabs;
    if (tabs.length < 2) return;
    const current = Math.max(0, tabs.findIndex((tab) => tab.id === ws.state.activeId));
    const next = tabs[(current + delta + tabs.length) % tabs.length];
    const restoreDiff = document.activeElement instanceof HTMLElement && !!document.activeElement.closest(".review-diff-focus");
    setVisualMode(false);
    ws.activate(next.id);
    queueMicrotask(() => {
      if (restoreDiff) focusDiffSelection();
      else document.querySelector<HTMLButtonElement>(`[data-context-tab="${next.id}"]`)?.focus({ preventScroll: true });
    });
  }
  function onKeyDown(event: KeyboardEvent) {
    const key = event.key.toLowerCase();
    const mod = event.metaKey || event.ctrlKey;
    if (mod && key === "w") {
      event.preventDefault();
      if (!document.querySelector(".modal-backdrop") && active()) requestCloseReview(active()!.id);
      return;
    }
    if (document.querySelector(".modal-backdrop")) return;
    const typing = event.target instanceof HTMLElement && !!event.target.closest("input,textarea,[contenteditable=true]");
    if (mod && key === "p") { event.preventDefault(); setPalette(true); return; }
    if (mod && key === "o") { event.preventDefault(); setOpenDialog(true); return; }
    if (mod && key === ",") { event.preventDefault(); setSettingsOpen(true); return; }
    if (event.shiftKey && key === "enter" && active()?.status === "ready" && !(event.target instanceof HTMLElement && event.target.closest("textarea"))) {
      event.preventDefault(); openSubmitReview(); return;
    }
    if (event.ctrlKey && event.shiftKey && key === "r") { event.preventDefault(); void ws.refreshActive(); return; }
    if (event.ctrlKey && key === "h") { event.preventDefault(); tree?.focus(); return; }
    if (event.ctrlKey && key === "l") { event.preventDefault(); diff?.focus(); return; }
    if (event.ctrlKey && key === "j") { event.preventDefault(); scrollDiff(48); return; }
    if (event.ctrlKey && key === "k") { event.preventDefault(); scrollDiff(-48); return; }
    if (typing || mod || event.altKey) return;
    const diffFocused = event.target instanceof HTMLElement && !!event.target.closest(".review-diff-focus");
    if (event.shiftKey && ["h", "l"].includes(key)) {
      event.preventDefault();
      activateRelativeTab(key === "h" ? -1 : 1);
      return;
    }
    if (diffFocused && event.shiftKey && ["j", "k"].includes(key)) {
      event.preventDefault();
      activateRelativeFile(key === "j" ? 1 : -1);
      return;
    }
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
        setPendingChord(true);
        gTimer = setTimeout(clearGPending, 700);
      }
      return;
    }
    if (diffFocused && ["h", "l", "arrowleft", "arrowright"].includes(key)) {
      event.preventDefault();
      switchDiffSide(key === "h" || key === "arrowleft" ? "LEFT" : "RIGHT");
      return;
    }
    if (diffFocused && ["j", "k", "arrowdown", "arrowup"].includes(key)) {
      event.preventDefault();
      navigateDiff(key === "j" || key === "arrowdown" ? 1 : -1, event.shiftKey || visualMode());
      return;
    }
    if (event.shiftKey && key === "c") { event.preventDefault(); goToComment(); return; }
    if (event.shiftKey && key === "p") { event.preventDefault(); reviewPendingComments(); return; }
    if (key === "escape") {
      if (active()?.commentTarget) cancelComment();
      else if (active()?.selectedLine || visualMode()) { setVisualMode(false); ws.clearLineSelection(); }
      return;
    }
    if (key === "/") { event.preventDefault(); filter?.focus(); }
    else if (key === "f") { event.preventDefault(); setFilePane((value) => !value); }
    else if (key === "t") { event.preventDefault(); setFlatFiles((value) => !value); }
    else if (key === "i") { event.preventDefault(); toggleInspector(); }
    else if (key === "s") { event.preventDefault(); toggleDiffMode(); }
    else if (key === "c") { event.preventDefault(); setVisualMode(false); ws.startComment(); }
    else if (key === "e") { event.preventDefault(); editCommentAction(); }
    else if (key === "r" && !event.shiftKey) {
      const threadId = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-thread-id]")?.dataset.threadId : undefined;
      if (threadId) { event.preventDefault(); ws.startReply(threadId); }
      else { event.preventDefault(); void ws.refreshActive(); }
    }
    else if (key === "backspace" && event.shiftKey) { event.preventDefault(); deleteCommentAction(); }
    else if (key === "v" && diffFocused) {
      event.preventDefault();
      if (visualMode()) setVisualMode(false);
      else {
        if (!active()?.selectedLine) navigateDiffTo(0, false);
        setVisualMode(true);
      }
    }
    else if (key === "x") { event.preventDefault(); ws.toggleViewed(); }
    else if (key === "r" && event.shiftKey) { event.preventDefault(); void ws.refreshActive(); }
    else if (key === "?") { event.preventDefault(); setHelp(true); }
  }

  function queueDeepLink(raw: string) {
    deepLinkQueue = deepLinkQueue.then(async () => {
      try {
        setSourceError("");
        setOpenDialog(false);
        await ws.openDeepLink(raw);
        if (ws.active()?.status === "ready") {
          setSourceError("");
          setOpenDialog(false);
          focusFileTree();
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
    void getVersion().then((version) => setAppVersion(betaChannelVersion(version))).catch(() => undefined);
    ws.restore();
    window.addEventListener("keydown", onKeyDown, true);
    agentRefreshTimer = window.setInterval(() => {
      if (document.visibilityState !== "visible" || active()?.session?.source.kind !== "agent") return;
      void ws.refreshActive();
    }, 2000);
    const onLocalDeepLink = (event: Event) => {
      const url = (event as CustomEvent<unknown>).detail;
      if (typeof url === "string") queueDeepLink(url);
    };
    window.addEventListener("quak:deep-link", onLocalDeepLink);
    let unlisten: (() => void) | undefined;
    let disposed = false;
    if ("__TAURI_INTERNALS__" in window) {
      void (async () => {
        const { getCurrent, onOpenUrl } = await import("@tauri-apps/plugin-deep-link");
        if (disposed) return;
        unlisten = await onOpenUrl((urls) => urls.forEach(queueDeepLink));
        if (disposed) { unlisten(); return; }
        const initial = await getCurrent();
        if (initial?.length) initial.forEach(queueDeepLink);
      })().catch((error: unknown) => {
        setSourceError(`Deep link setup: ${String(error)}`);
        setOpenDialog(true);
      });
    }
    onCleanup(() => {
      disposed = true;
      clearGPending();
      window.removeEventListener("keydown", onKeyDown, true);
      window.clearInterval(agentRefreshTimer);
      window.removeEventListener("quak:deep-link", onLocalDeepLink);
      unlisten?.();
    });
  });

  return (
    <main class="review-app">
      <header class="review-header" onMouseDown={startWindowDrag}>
        <div class="review-brand"><QuakLogo class="review-wordmark" /><ProductLabel>review</ProductLabel></div>
        <ContextTabs
          class="review-tabs"
          label="Open reviews"
          tabs={ws.state.tabs.map((tab) => ({
            id: tab.id,
            label: tabTitle(tab.session) || (tab.status === "loading" ? "Loading review…" : "Review error"),
            icon: tab.session?.source.kind === "agent" ? "terminal" : "pullRequest",
            badge: tab.status === "loading" ? "Loading" : tab.status === "error" ? "Error" : hasUnsavedReview(tab) ? "Pending" : undefined,
            tone: tab.status === "error" ? "danger" : "pending",
            dirty: tab.status === "ready" && hasUnsavedReview(tab),
          }))}
          active={ws.state.activeId}
          onChange={(id) => { setVisualMode(false); ws.activate(id); }}
          onClose={(id) => { setVisualMode(false); requestCloseReview(id); }}
        />
        <IconButton icon="settings" size="sm" label="Appearance settings" onClick={() => setSettingsOpen(true)} />
        <Button variant="ghost" size="sm" onClick={() => setOpenDialog(true)}><Icon name="plus" size={14} /> Open review <Kbd keys="Cmd+O" size="sm" /></Button>
      </header>

      <Show when={active()} fallback={<div class="review-empty"><div class="review-empty-content"><div class="review-empty-logo"><QuakLogo /></div><EmptyState title="No reviews open!" description="Press ⌘O to open a review, or send one from Quak GH or your agent."><Button variant="primary" size="sm" onClick={() => setOpenDialog(true)}>Open review <Kbd keys="Cmd+O" size="sm" /></Button><Button variant="ghost" size="sm" onClick={() => setHelp(true)}>View shortcuts <Kbd keys="?" size="sm" /></Button></EmptyState></div></div>}>
        {(tab) => (
          <>
            <div class="review-source-strip">
              <Badge variant="primary"><Icon name={tab().session?.source.kind === "agent" ? "terminal" : "pullRequest"} size={11} /> {tab().session?.source.kind === "agent" ? "Agent" : "GitHub"}</Badge>
              <span class="review-source-label">{sourceLabel(tab().session)}</span>
              <span class="review-branch">{tab().session?.title}</span>
              <Show when={tab().refreshError}><span class="review-refresh-error" role="alert">{tab().refreshError}</span></Show>
              <span class="review-changes">{tab().session ? `+${tab().session!.files.reduce((n, file) => n + file.additions, 0)} -${tab().session!.files.reduce((n, file) => n + file.deletions, 0)}` : ""}</span>
              <Show when={tab().lastSubmissionUrl}><span class="review-submitted" title={tab().lastSubmissionUrl}><Icon name="check" size={12} /> Submitted</span></Show>
              <Button variant="ghost" size="sm" aria-label="Go to comment" onClick={goToComment} disabled={fileComments().length === 0}><Icon name="comment" size={13} /> Go to comment <Kbd keys="Shift+C" size="sm" /></Button>
              <Button variant="ghost" size="sm" aria-label={`Review pending (${pendingCount()})`} onClick={reviewPendingComments} disabled={pendingCount() === 0}><Icon name="list" size={13} /> Review pending ({pendingCount()}) <Kbd keys="Shift+P" size="sm" /></Button>
              <Button variant="secondary" size="sm" onClick={openSubmitReview} disabled={tab().status !== "ready" || tab().submitting}>{tab().submitting ? "Submitting…" : `Submit review (${pendingCount()})`} <Kbd keys="Shift+Enter" size="sm" /></Button>
            </div>
            <Show when={tab().status === "loading"}><div class="review-loading"><Spinner label="Loading review…" /></div></Show>
            <Show when={tab().status === "error"}><div class="review-empty"><EmptyState title="Review failed to load" description={tab().error ?? "Unknown error"} icon="warning" /></div></Show>
            <Show when={tab().status === "ready" && tab().session}>
              <div class={`review-workspace ${!filePane() ? "no-files" : ""} ${!tab().inspector ? "no-inspector" : ""}`} style={`--review-file-width: ${ws.state.fileSidebarWidth}px`}>
                <Show when={filePane()}>
                  <aside class="review-files">
                    <div class="review-file-tools">
                      <FilterInput value={tab().filter} onInput={ws.setFilter} onSubmit={() => tree?.focus()} onEscape={() => { ws.setFilter(""); tree?.focus(); }} placeholder="Filter files…" ref={(element) => { filter = element; }} />
                      <Button variant="ghost" size="sm" icon={flatFiles() ? "folder" : "list"} title={flatFiles() ? "Show folder tree" : "Show flat file list"} aria-label={flatFiles() ? "Show folder tree" : "Show flat file list"} aria-pressed={flatFiles()} onClick={() => setFlatFiles((value) => !value)} />
                    </div>
                    <div class="review-files-meta"><span>Reviewed {viewedCount()}/{tab().session?.files.length}</span><span>{viewedCount()}/{tab().session?.files.length} ✓</span></div>
                    <div class="review-file-scroll"><ReviewFileTree viewedPaths={tab().viewed} flat={flatFiles()} reviewId={tab().id} files={tab().session?.files ?? []} filter={tab().filter} selectedPath={tab().selectedPath} expandedIds={tab().expanded} onExpandedChange={(ids) => ws.setExpanded(new Set(ids))} onSelectFile={(file) => selectReviewFile(file.path)} onActivateFile={(file) => activateReviewFile(file.path)} ref={(element) => { tree = element; }} /></div>
<div class="review-sidebar-resizer" role="separator" aria-label="Resize file sidebar" aria-orientation="vertical" aria-valuemin={200} aria-valuemax={560} aria-valuenow={ws.state.fileSidebarWidth} aria-valuetext={`${ws.state.fileSidebarWidth} pixels`} tabIndex={0} onPointerDown={startSidebarResize} onPointerMove={moveSidebarResize} onPointerUp={stopSidebarResize} onPointerCancel={stopSidebarResize} onKeyDown={resizeSidebarWithKeyboard} onDblClick={() => ws.setFileSidebarWidth(340)} />
                  </aside>
                </Show>
                <div class="review-diff-focus" ref={diff} tabIndex={-1} aria-label="Diff viewer">
                  <DiffViewer theme={appearance.resolved()} colorTheme={appearance.settings().colorTheme} visualMode={visualMode()} ref={(handle) => { diffViewer = handle; }} onSaveComment={saveComment} onCancelComment={cancelComment} onEditComment={editCommentAction} onDeleteComment={deleteCommentAction} />
                </div>
                <Show when={tab().inspector}>
                  <aside class="review-inspector" aria-label="Review inspector">
                    <header>Review <button aria-label="Close inspector" onClick={ws.toggleInspector}><Icon name="close" size={14} /></button></header>
                    <div class="review-file-info"><Icon name="file" size={14} /><code>{tab().selectedPath?.split("/").pop()}</code><Badge variant="primary">{tab().session!.files.find((file) => file.path === tab().selectedPath)?.status === "renamed" ? "R" : "M"}</Badge></div>
                    <div class="review-file-stats"><span><i class="add" /> +{tab().session!.files.find((file) => file.path === tab().selectedPath)?.additions}</span><span><i class="delete" /> -{tab().session!.files.find((file) => file.path === tab().selectedPath)?.deletions}</span><span><Icon name="comment" size={12} /> {fileComments().length}</span><span><Icon name="view" size={12} /> 1</span></div>
                    <Show when={fileComments().some((comment) => comment.stale)}>
                      <section class="review-comments"><h3>Needs review <span>{fileComments().filter((comment) => comment.stale).length}</span></h3>
                        <For each={fileComments().filter((comment) => comment.stale)}>{(comment) => <InlineCommentThread comment={comment} onEdit={editCommentAction} onDelete={deleteCommentAction} />}</For>
                      </section>
                    </Show>
                    <section class="review-pending" ref={pendingReview} tabIndex={-1} aria-label="Pending review"><span>Pending review</span><span>{pendingCount()} comments</span><p>Drafts are saved on this device. Submit to {tab().session?.source.kind === "agent" ? "return them to the agent" : "publish them to GitHub"}.</p><Show when={tab().submissionError}><p class="review-submit-error" role="alert">{tab().submissionError}</p></Show><Button variant="secondary" size="sm" onClick={openSubmitReview} disabled={pendingCount() === 0 || tab().submitting}>Submit review</Button></section>
                  </aside>
                </Show>
              </div>
            </Show>
          </>
        )}
      </Show>

      <ReviewStatusBar mode={vimMode()} pendingChord={pendingChord()} position={reviewPosition()} viewed={viewedCount()} files={active()?.session?.files.length ?? 0} pendingComments={pendingCount()} commenting={Boolean(active()?.commentTarget)} />

      <Modal open={openDialog()} title="Open GitHub pull request" width={420} onClose={() => setOpenDialog(false)}>
        <form class="review-open-form" onSubmit={(event) => { event.preventDefault(); void openReview(); }}>
          <p>Load a real pull request through the authenticated gh CLI.</p>
          <Input label="Pull request" placeholder="owner/repo#123" value={sourceInput()} onInput={(event) => setSourceInput(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void openReview(); } }} autofocus />
          <Show when={sourceError()}><p role="alert">{sourceError()}</p></Show>
          <Button type="submit" variant="primary" disabled={ws.state.tabs.some((tab) => tab.status === "loading")}>Open review</Button>
        </form>
      </Modal>
      <ReviewSettingsModal open={settingsOpen()} onClose={() => setSettingsOpen(false)} settings={appearance.settings} resolved={appearance.resolved} onUpdate={appearance.update} currentVersion={appVersion()} />
      <Modal open={submitOpen()} title={isAgent() ? "Send agent feedback" : "Submit GitHub review"} width={560} onClose={() => { if (!active()?.submitting) setSubmitOpen(false); }}>
        <form class="review-submit-form" onSubmit={(event) => { event.preventDefault(); void submitReview(); }} onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); event.currentTarget.requestSubmit(); } }}>
          <p>{isAgent() ? "Return this feedback to the agent through its local handoff file." : "Publish this review and its pending comments to"} <strong>{sourceLabel(active()?.session)}</strong>.</p>
          <Textarea label="Review summary" value={reviewBody()} onInput={(event) => setReviewBody(event.currentTarget.value)} rows={4} autofocus required={reviewEvent() === "request-changes"} placeholder={reviewEvent() === "request-changes" ? "Explain the required changes…" : "Add an overall review summary (optional with comments)…"} />
          <Select label="Review decision" value={reviewEvent()} onChange={(value) => setReviewEvent(value as ReviewEvent)} options={reviewOptions()} disabled={active()?.submitting} />
          <Show when={active()?.comments.length}><div class="review-submit-comments"><h3>Pending comments <Badge variant="outline">{pendingCount()}</Badge></h3><For each={active()?.comments}>{(comment) => <div><code>{comment.path}:{comment.line}</code><p>{comment.body}</p></div>}</For></div></Show>
          <Show when={staleCount() > 0}><p class="review-submit-error" role="alert">{staleCount()} pending comment{staleCount() === 1 ? "" : "s"} could not be matched after the update. Delete and recreate {staleCount() === 1 ? "it" : "them"} on the current diff before submitting.</p></Show>
          <Show when={active()?.submissionError}><p class="review-submit-error" role="alert">{active()?.submissionError}</p></Show>
          <div class="review-submit-actions"><Button type="button" variant="ghost" onClick={() => setSubmitOpen(false)} disabled={active()?.submitting}>Cancel <Kbd keys="Esc" size="sm" /></Button><Button type="submit" variant="primary" disabled={active()?.submitting || staleCount() > 0}>{active()?.submitting ? (isAgent() ? "Writing feedback…" : "Publishing to GitHub…") : (isAgent() ? "Send feedback" : "Publish review")} <Kbd keys="Cmd+Enter" size="sm" /></Button></div>
        </form>
      </Modal>
      <Modal open={!!commentToDelete()} title="Delete GitHub comment?" width={420} onClose={() => { if (!active()?.commentSaving) setCommentToDelete(null); }}>
        <div class="review-delete-comment">
          <p>This permanently deletes the submitted comment on GitHub. This action cannot be undone.</p>
          <blockquote>{allComments().find((comment) => comment.id === commentToDelete())?.body}</blockquote>
          <div class="review-submit-actions">
            <Button variant="ghost" onClick={() => setCommentToDelete(null)} disabled={active()?.commentSaving}>Cancel</Button>
            <Button variant="danger" onClick={() => void confirmDeleteSubmittedComment()} disabled={active()?.commentSaving}>{active()?.commentSaving ? "Deleting…" : "Delete comment"}</Button>
          </div>
        </div>
      </Modal>
      <ConfirmModal
        open={Boolean(closeReviewId())}
        title="Close review?"
        message="This review has pending or in-progress comments. They stay on this device and will be restored when you reopen the review."
        confirmLabel="Close review"
        danger
        onConfirm={() => { if (closeReviewId()) closeReviewNow(closeReviewId()!); }}
        onClose={() => setCloseReviewId(null)}
      />
      <CommandPalette open={palette()} items={commands()} scopes={SCOPES} onClose={() => setPalette(false)} title="Command Palette" placeholder="Search commands…" variant="gh" />
      <Modal open={help()} title="Review keyboard shortcuts" width={520} onClose={() => setHelp(false)}>
        <div class="review-help"><For each={HELP}>{([keys, label]) => <div><kbd>{keys}</kbd><span>{label}</span></div>}</For></div>
      </Modal>
    <UpdateNotice currentVersion={appVersion()} />
  </main>
  );
}
