import { createEffect, createMemo, createResource, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Button, EmptyState, highlightCode, Icon, Spinner, Textarea, type ColorTheme } from "@quak/ui";
import { commentAnchorIncludes, normalizeCommentAnchor, type ReviewComment, type ReviewCommentReply, type ReviewCommentAnchor, type ReviewSide } from "@quak/review-core";
import { languageForPath, parseDiff, type DiffCell } from "../lib/diff";
import { canManageReviewComment, useReviewWorkspace, type ReviewTab } from "../stores/review";
import { rowOffsets, virtualRowRange } from "../lib/virtualRows";

type DiffRow = ReturnType<typeof parseDiff>[number];
export interface DiffRowDescriptor { id: string; leftLine?: number; rightLine?: number }
export interface DiffViewerHandle {
  rows: () => DiffRowDescriptor[];
  focusRow: (id: string, side?: ReviewSide, onFocus?: () => void) => void;
  revealRow: (id: string) => void;
}
export interface DiffViewerProps {
  theme: "dark" | "light";
  colorTheme: ColorTheme;
  visualMode: boolean;
  onSaveComment: () => void;
  onCancelComment: () => void;
  onEditComment: (id: string) => void;
  onDeleteComment: (id: string) => void;
  ref?: (handle: DiffViewerHandle | undefined) => void;
}

function tabComments(tab: ReviewTab | undefined): ReviewComment[] {
  return tab ? [...(tab.session?.comments ?? []), ...tab.comments] : [];
}

function commentLineLabel(anchor: ReviewCommentAnchor): string {
  const normalized = normalizeCommentAnchor(anchor);
  const side = normalized.side === "LEFT" ? "Original" : "New";
  const start = normalized.startLine ?? normalized.line;
  return start === normalized.line ? `${side} line ${start}` : `${side} lines ${start}–${normalized.line}`;
}

function DiffCode(props: { cell?: DiffCell; language: string; theme: "dark" | "light"; colorTheme: ColorTheme }) {
  const [shouldHighlight, setShouldHighlight] = createSignal(false);
  let element: HTMLDivElement | undefined;
  onMount(() => {
    if (!element || !props.cell) return;
    if (!("IntersectionObserver" in window)) { setShouldHighlight(true); return; }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      setShouldHighlight(true);
      observer.disconnect();
    }, { root: element.closest(".review-diff-focus"), rootMargin: "800px 0px" });
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  });
  const [html] = createResource(
    () => shouldHighlight() && props.cell ? { source: props.cell.text, language: props.language, theme: props.theme, colorTheme: props.colorTheme } : null,
    ({ source, language, theme, colorTheme }) => highlightCode(source || " ", language, theme, colorTheme),
  );
  return (
    <div ref={element} class={`diff-code diff-${props.cell?.kind ?? "empty"} ${props.cell?.kind ?? "empty"}`}>
      <Show when={props.cell && html()} fallback={props.cell?.text}>
        <div class="diff-highlight" innerHTML={html()} />
      </Show>
    </div>
  );
}

function LineNumber(props: { cell?: DiffCell; side: ReviewSide; path: string; selectedLine?: ReviewCommentAnchor; comments: ReviewComment[] }) {
  const ws = useReviewWorkspace();
  const anchor = (): ReviewCommentAnchor | undefined => props.cell
    ? { path: props.path, side: props.side, line: props.cell.line }
    : undefined;
  const selected = () => {
    const target = anchor();
    return !!props.selectedLine && !!target && commentAnchorIncludes(props.selectedLine, target.path, target.side, target.line);
  };
  const commentCount = () => {
    const target = anchor();
    return target ? props.comments.filter((comment) => commentAnchorIncludes(comment, target.path, target.side, target.line)).length : 0;
  };
  return props.cell ? (
    <button
      type="button"
      class={`diff-line-number ${props.cell.kind} ${selected() ? "selected" : ""} ${commentCount() ? "has-comments" : ""}`}
      aria-label={`Select ${props.side === "LEFT" ? "original" : "new"} line ${props.cell.line}`}
      title={commentCount() ? `${commentCount()} comment${commentCount() === 1 ? "" : "s"}` : "Select line. Shift-click for a range. Double-click to comment."}
      aria-pressed={selected()}
      data-side={props.side}
      data-line={props.cell.line}
      onClick={(event) => {
        event.stopPropagation();
        if (anchor()) ws.selectLine(anchor()!, event.shiftKey);
      }}
      onDblClick={(event) => {
        event.stopPropagation();
        if (anchor()) ws.startComment(anchor());
      }}
    >
      {props.cell.line}
    </button>
  ) : <div class="diff-line-number empty" />;
}

function InlineCommentEditor(props: { onSave: () => void; onCancel: () => void }) {
  const ws = useReviewWorkspace();
  let input: HTMLTextAreaElement | undefined;
  onMount(() => queueMicrotask(() => input?.focus({ preventScroll: true })));
  const editingSubmitted = () => {
    const tab = ws.active();
    return tab?.session?.comments.some((comment) => comment.id === tab.editingCommentId) ?? false;
  };
  return (
    <form class="review-comment-editor" onSubmit={(event) => { event.preventDefault(); props.onSave(); }}>
      <div class="review-comment-anchor"><Icon name="comment" size={12} /> {commentLineLabel(ws.active()!.commentTarget!)}</div>
      <Textarea
        label={editingSubmitted() ? "Edit submitted comment" : ws.active()?.editingCommentId ? "Edit pending comment" : "Pending comment"}
        placeholder="Write a comment…"
        rows={4}
        value={ws.active()?.commentBody ?? ""}
        onInput={(event) => ws.setCommentBody(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") { event.preventDefault(); props.onCancel(); }
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); props.onSave(); }
        }}
        ref={(element) => { input = element; }}
      />
      <div class="review-comment-actions">
        <Button type="submit" variant="primary" size="sm" disabled={!ws.active()?.commentBody.trim() || ws.active()?.commentSaving}>{editingSubmitted() ? "Update on GitHub" : ws.active()?.editingCommentId ? "Update comment" : "Add comment"}</Button>
        <Button type="button" variant="ghost" size="sm" onClick={props.onCancel}>Cancel</Button>
        <kbd>⌘↵</kbd>
      </div>
      <Show when={ws.active()?.commentError}><p class="review-comment-error" role="alert">{ws.active()?.commentError}</p></Show>
    </form>
  );
}

export function InlineCommentThread(props: { comment: ReviewComment; replies?: ReviewCommentReply[]; nested?: boolean; onEdit: (id: string) => void; onDelete: (id: string) => void }) {
  const ws = useReviewWorkspace();
  const manageable = () => canManageReviewComment(ws.active(), props.comment);
  const replies = () => props.replies ?? [];
  const thread = () => props.nested ? undefined : ws.active()?.threads.find((item) => item.parentId === props.comment.id || item.comments.some((comment) => comment.id === props.comment.id && !comment.parentId));
  const status = () => thread()?.resolved ? "Resolved" : thread()?.outdated || props.comment.stale ? "Needs review" : props.comment.state === "pending" ? "Pending" : !thread() && props.comment.author ? `@${props.comment.author} · Submitted` : "Submitted";
  return (
    <>
      <article class={`review-comment ${props.nested ? "review-reply" : ""}`} data-comment-id={props.comment.id} data-thread-id={thread()?.id} tabIndex={0} aria-label={`${status()} comment at line ${props.comment.line}`}>
        <header>
          <span>{props.nested ? (props.comment.author ? `@${props.comment.author}` : "Reply") : commentLineLabel(props.comment)}</span>
          <span class={`review-comment-pending ${thread()?.resolved ? "resolved" : props.comment.state}`}>{status()}</span>
        </header>
        <div class="review-comment-meta">
          <Show when={props.comment.author}><span>@{props.comment.author}</span></Show>
          <Show when={props.comment.updatedAt ?? props.comment.createdAt}><time>{(props.comment.updatedAt ?? props.comment.createdAt)?.slice(0, 10)}</time></Show>
          <Show when={!props.nested && replies().length}><span>{replies().length} {replies().length === 1 ? "reply" : "replies"}</span></Show>
        </div>
        <Show when={props.comment.staleReason}><p class="review-comment-error">{props.comment.staleReason}</p></Show>
        <p>{props.comment.body}</p>
        <Show when={manageable() || (thread() && !thread()!.resolved)}>
          <footer>
            <Show when={manageable()}>
              <Button size="sm" variant="ghost" onClick={() => props.onEdit(props.comment.id)} disabled={!!props.comment.stale}>Edit <kbd>e</kbd></Button>
              <Button size="sm" variant="ghost" onClick={() => props.onDelete(props.comment.id)}>Delete <kbd>⇧⌫</kbd></Button>
            </Show>
            <Show when={thread() && !thread()!.resolved}>
              <Button size="sm" variant="ghost" onClick={() => ws.startReply(thread()!.id)}><Icon name="comment" size={12} /> Reply <kbd>r</kbd></Button>
            </Show>
          </footer>
        </Show>
      </article>
      <Show when={!props.nested}>
        <div class="review-thread-replies"><For each={replies()}>{(reply) => <InlineCommentThread comment={reply.comment} replies={reply.children} nested onEdit={props.onEdit} onDelete={props.onDelete} />}</For></div>
        <Show when={thread() && ws.active()?.replyingThreadId === thread()!.id}>
          <form class="review-reply-editor" onSubmit={(event) => { event.preventDefault(); void ws.replyToThread(); }}>
            <Textarea label="Reply to thread" rows={3} value={ws.active()?.replyBody ?? ""} onInput={(event) => ws.setReplyBody(event.currentTarget.value)} onKeyDown={(event) => {
              if (event.key === "Escape") { event.preventDefault(); ws.cancelReply(); }
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); void ws.replyToThread(); }
            }} autofocus />
            <Show when={ws.active()?.replyError}><p class="review-comment-error" role="alert">{ws.active()?.replyError}</p></Show>
            <div class="review-comment-actions">
              <Button type="submit" size="sm" variant="primary" disabled={!ws.active()?.replyBody.trim() || ws.active()?.replySaving}>{ws.active()?.replySaving ? "Posting…" : "Post reply"}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={ws.cancelReply}>Cancel</Button>
              <kbd>⌘↵</kbd>
            </div>
          </form>
        </Show>
      </Show>
    </>
  );
}

export function DiffViewer(props: DiffViewerProps) {
  const ws = useReviewWorkspace();
  const source = () => {
    const tab = ws.active();
    const file = ws.selectedFile();
    return tab?.session && file ? `${tab.id}:${file.path}:${tab.fileRevision ?? 0}` : null;
  };
  const [diff] = createResource(source, async () => {
    try {
      return await ws.loadDiff();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return undefined;
      throw error;
    }
  });
  const mode = createMemo(() => ws.active()?.mode);
  const hideWhitespace = createMemo(() => ws.active()?.hideWhitespace);
  const rows = createMemo(() => parseDiff(diff()?.patch ?? "", mode(), hideWhitespace()));
  const [measuredHeights, setMeasuredHeights] = createSignal<Record<string, number>>({});
  const [scrollPosition, setScrollPosition] = createSignal(0);
  const [viewportHeight, setViewportHeight] = createSignal(0);
  let list: HTMLDivElement | undefined;
  let scroller: HTMLElement | undefined;
  const panes: Partial<Record<ReviewSide, HTMLDivElement>> = {};
  const horizontalBars: Partial<Record<ReviewSide, HTMLDivElement>> = {};
  let syncingHorizontal = false;
  const syncHorizontalExtents = () => {
    const left = panes.LEFT;
    const right = panes.RIGHT;
    if (!left || !right) return;
    const leftContent = left.querySelector<HTMLElement>(".diff-pane-content");
    const rightContent = right.querySelector<HTMLElement>(".diff-pane-content");
    const width = Math.max(left.scrollWidth, right.scrollWidth);
    if (leftContent && rightContent && width > 0) {
      leftContent.style.minWidth = `${width}px`;
      rightContent.style.minWidth = `${width}px`;
    }
    for (const side of ["LEFT", "RIGHT"] as const) {
      const spacer = horizontalBars[side]?.firstElementChild as HTMLElement | undefined;
      if (spacer) spacer.style.width = `${panes[side]?.scrollWidth ?? 0}px`;
    }
  };
  const syncHorizontal = (side: ReviewSide, sourceOverride?: HTMLElement) => {
    if (syncingHorizontal) return;
    syncHorizontalExtents();
    const source = sourceOverride ?? panes[side];
    if (!source) return;
    syncingHorizontal = true;
    for (const targetSide of ["LEFT", "RIGHT"] as const) {
      if (panes[targetSide]) panes[targetSide]!.scrollLeft = source.scrollLeft;
      if (horizontalBars[targetSide]) horizontalBars[targetSide]!.scrollLeft = source.scrollLeft;
    }
    requestAnimationFrame(() => { syncingHorizontal = false; });
  };
  const setupPane = (side: ReviewSide, element: HTMLDivElement) => {
    panes[side] = element;
    const onScroll = () => syncHorizontal(side);
    const onWheel = (event: WheelEvent) => {
      if (!event.shiftKey) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!delta) return;
      event.preventDefault();
      const multiplier = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? element.clientWidth : 1;
      element.scrollLeft += delta * multiplier;
      syncHorizontal(side);
    };
    element.addEventListener("scroll", onScroll, { passive: true });
    element.addEventListener("wheel", onWheel, { passive: false });
    onCleanup(() => { element.removeEventListener("scroll", onScroll); element.removeEventListener("wheel", onWheel); if (panes[side] === element) delete panes[side]; });
  };
  const setupHorizontalBar = (side: ReviewSide, element: HTMLDivElement) => {
    horizontalBars[side] = element;
    queueMicrotask(syncHorizontalExtents);
    const onScroll = () => syncHorizontal(side, element);
    element.addEventListener("scroll", onScroll, { passive: true });
    onCleanup(() => { element.removeEventListener("scroll", onScroll); if (horizontalBars[side] === element) delete horizontalBars[side]; });
  };
  createEffect(() => { rows(); setMeasuredHeights({}); });
  const offsets = createMemo(() => rowOffsets(rows().map((row) => measuredHeights()[row.id] ?? (row.kind === "hunk" ? 24 : 26))));
  let previousOffsetHeight = 0;
  createEffect(() => {
    const height = viewportHeight();
    const nextHeight = offsets().at(-1) ?? 0;
    if (scroller && height && previousOffsetHeight > height && nextHeight <= height) {
      scroller.scrollTop = 0;
      setScrollPosition(0);
    }
    previousOffsetHeight = nextHeight;
  });
  const listTop = () => 0;
  const range = createMemo(() => virtualRowRange(
    offsets(),
    Math.max(0, scrollPosition() - listTop()),
    viewportHeight(),
  ));
  const visibleRows = createMemo(() => rows().slice(range().start, range().end));
  const descriptors = () => rows().flatMap((row) => row.kind === "hunk" ? [] : [{
    id: row.id,
    leftLine: row.left?.line,
    rightLine: row.right?.line,
  }]);
  const observedRows = new Set<HTMLElement>();
  const rowIds = new WeakMap<HTMLElement, string>();
  const pendingMeasurements = new Set<HTMLElement>();
  let measurementFrame = 0;
  const measurePendingRows = () => {
    measurementFrame = 0;
    const current = measuredHeights();
    const updates: Record<string, number> = {};
    let changed = false;
    const grouped = new Map<string, number>();
    for (const element of pendingMeasurements) {
      const id = rowIds.get(element);
      const height = element.getBoundingClientRect().height;
      if (id && height) grouped.set(id, Math.max(grouped.get(id) ?? 0, height));
    }
    for (const [id, height] of grouped) {
      if (Math.abs((current[id] ?? 0) - height) < 1) continue;
      if (updates[id] === undefined) changed = true;
      updates[id] = height;
    }
    let compensation = 0;
    if (scroller && changed) {
      const currentOffsets = offsets();
      const contentScroll = Math.max(0, scroller.scrollTop - listTop());
      const firstVisible = rows().findIndex((_, index) => currentOffsets[index + 1] > contentScroll);
      const indices = new Map(rows().map((row, index) => [row.id, index]));
      for (const element of pendingMeasurements) {
        const id = rowIds.get(element);
        const index = id ? indices.get(id) : undefined;
        if (!id || index === undefined || index >= firstVisible || updates[id] === undefined) continue;
        const row = rows()[index];
        const estimated = row.kind === "hunk" ? 24 : 26;
        compensation += updates[id] - (current[id] ?? estimated);
      }
    }
    pendingMeasurements.clear();
    if (compensation && scroller) {
      scroller.scrollTo({ top: Math.max(0, scroller.scrollTop + compensation), behavior: "instant" });
      setScrollPosition(scroller.scrollTop);
    }
    if (changed) setMeasuredHeights((heights) => ({ ...heights, ...updates }));
  };
  const scheduleMeasurement = (element: HTMLElement) => {
    pendingMeasurements.add(element);
    if (!measurementFrame) measurementFrame = requestAnimationFrame(measurePendingRows);
  };
  const rowObserver = new ResizeObserver((entries) => {
    for (const entry of entries) scheduleMeasurement(entry.target as HTMLElement);
  });
  createEffect(() => {
    visibleRows();
    queueMicrotask(() => {
      for (const element of observedRows) {
        if (element.isConnected) continue;
        rowObserver.unobserve(element);
        observedRows.delete(element);
        pendingMeasurements.delete(element);
      }
    });
  });
  const observeRow = (row: DiffRow, element: HTMLElement) => {
    rowIds.set(element, row.id);
    observedRows.add(element);
    rowObserver.observe(element);
    scheduleMeasurement(element);
  };
  const reobserveConnectedRows = () => {
    for (const element of list?.querySelectorAll<HTMLElement>(".diff-inline-item, .diff-hunk") ?? []) {
      const id = element.id || element.querySelector<HTMLElement>(".diff-row")?.id;
      if (!id) continue;
      if (!observedRows.has(element)) {
        rowIds.set(element, id);
        observedRows.add(element);
        rowObserver.observe(element);
      }
      scheduleMeasurement(element);
    }
  };
  onCleanup(() => {
    rowObserver.disconnect();
    focusGeneration += 1;
    observedRows.clear();
    pendingMeasurements.clear();
    if (measurementFrame) cancelAnimationFrame(measurementFrame);
  });
  const revealRow = (id: string) => {
    if (!scroller) return;
    const index = rows().findIndex((row) => row.id === id);
    if (index < 0) return;
    const top = Math.max(0, listTop() + offsets()[index] - (scroller.clientHeight - (offsets()[index + 1] - offsets()[index])) / 2);
    scroller.scrollTo({ top, behavior: "instant" });
    setScrollPosition(scroller.scrollTop);
  };
  let focusGeneration = 0;
  const focusRow = (id: string, side?: ReviewSide, onFocus?: () => void) => {
    const generation = ++focusGeneration;
    const focus = (remaining: number) => {
      if (generation !== focusGeneration || !list?.isConnected) return;
      const row = list?.querySelector<HTMLElement>(`.diff-row[data-row-id="${id}"]${side ? `[data-side="${side}"]` : ""}`) ?? document.getElementById(id);
      const buttons = [...(row?.querySelectorAll<HTMLButtonElement>("button.diff-line-number") ?? [])];
      const button = buttons.find((item) => item.dataset.side === side) ?? buttons.at(-1);
      if (button) {
        button.focus({ preventScroll: true });
        onFocus?.();
        return;
      }
      if (remaining <= 0) return;
      revealRow(id);
      requestAnimationFrame(() => focus(remaining - 1));
    };
    revealRow(id);
    requestAnimationFrame(() => focus(12));
  };
  onMount(() => {
    scroller = list;
    if (!scroller) return;
    let width = scroller.clientWidth;
    const update = () => {
      if (scroller!.clientWidth !== width) {
        width = scroller!.clientWidth;
        setMeasuredHeights({});
      }
      setScrollPosition(scroller!.scrollTop);
      setViewportHeight(scroller!.clientHeight);
      syncHorizontalExtents();
    };
    scroller.addEventListener("scroll", update, { passive: true });
    const horizontalWheel = (event: WheelEvent) => {
      if (!event.shiftKey) return;
      if (mode() === "split") return;
      const rawDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!rawDelta) return;
      event.preventDefault();
      const multiplier = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? scroller!.clientWidth : 1;
      scroller!.scrollLeft += rawDelta * multiplier;
    };
    scroller.addEventListener("wheel", horizontalWheel, { passive: false });
    const observer = new ResizeObserver(() => {
      update();
      queueMicrotask(reobserveConnectedRows);
    });
    observer.observe(scroller);
    update();
    props.ref?.({ rows: descriptors, focusRow, revealRow });
    onCleanup(() => {
      scroller?.removeEventListener("scroll", update);
      scroller?.removeEventListener("wheel", horizontalWheel);
      observer.disconnect();
      props.ref?.(undefined);
    });
  });
  const language = () => languageForPath(ws.selectedFile()?.path ?? "");
  const selectRow = (row: DiffRow, extend = false, side?: ReviewSide) => {
    const cell = side === "LEFT" ? row.left : side === "RIGHT" ? row.right : row.right ?? row.left;
    const file = ws.selectedFile();
    if (cell && file) ws.selectLine({ path: file.path, side: side ?? (row.right ? "RIGHT" : "LEFT"), line: cell.line }, extend);
  };
  const currentSelectedLine = createMemo(() => ws.active()?.selectedLine);
  const commentTarget = createMemo(() => ws.active()?.commentTarget);
  const comments = createMemo(() => tabComments(ws.active()));
  const editingCommentId = createMemo(() => ws.active()?.editingCommentId);
  const selectedRow = (row: DiffRow, selected = currentSelectedLine()) => {
    return !!selected && [row.left && { cell: row.left, side: "LEFT" }, row.right && { cell: row.right, side: "RIGHT" }]
      .some((item) => item && commentAnchorIncludes(selected, ws.selectedFile()?.path ?? "", item.side as ReviewSide, item.cell.line));
  };
  const matchesRow = (anchor: ReviewCommentAnchor, row: DiffRow) => {
    if (anchor.path !== ws.selectedFile()?.path) return false;
    const cell = anchor.side === "LEFT" ? row.left : row.right;
    return cell?.line === anchor.line;
  };
  const commentsForRow = (row: DiffRow, side?: ReviewSide): ReviewCommentReply[] => {
    return ws.commentTrees().filter((node) => {
      const comment = node.comment;
      return comment.id !== editingCommentId() && (!side || comment.side === side) && matchesRow(comment, row);
    });
  }
  const editorForRow = (row: DiffRow, side?: ReviewSide) => {
    const target = commentTarget();
    return !!target && (!side || target.side === side) && (() => {
      const cell = target.side === "LEFT" ? row.left : row.right;
      return target.path === ws.selectedFile()?.path && cell?.line === target.line;
    })();
  };
  const splitRow = (row: DiffRow, side: ReviewSide) => {
    const cell = side === "LEFT" ? row.left : row.right;
    return (
      <div class="diff-inline-item" ref={(element) => observeRow(row, element)}>
        <div class={`diff-row ${row.kind} ${selectedRow(row, currentSelectedLine()) ? `selected ${currentSelectedLine()?.side === "RIGHT" ? "right-active" : "left-active"}` : ""}`} data-row-id={row.id} data-side={side} onClick={(event) => selectRow(row, event.shiftKey, side)}>
          <LineNumber cell={cell} side={side} path={ws.selectedFile()?.path ?? ""} selectedLine={currentSelectedLine()} comments={comments()} />
          <DiffCode cell={cell} language={language()} theme={props.theme} colorTheme={props.colorTheme} />
        </div>
        <Show when={editorForRow(row, side) || commentsForRow(row, side).length > 0}>
          <div class={`diff-inline-feedback ${side.toLowerCase()}`}>
            <Show when={editorForRow(row, side)}><InlineCommentEditor onSave={props.onSaveComment} onCancel={props.onCancelComment} /></Show>
            <For each={commentsForRow(row, side)}>{(comment) => <InlineCommentThread comment={comment.comment} replies={comment.children} onEdit={props.onEditComment} onDelete={props.onDeleteComment} />}</For>
          </div>
        </Show>
      </div>
    );
  };
  const splitPane = (side: ReviewSide) => (
    <div class={`diff-pane diff-pane-${side.toLowerCase()}`} ref={(element) => setupPane(side, element)}>
      <div class="diff-pane-content">
      <div aria-hidden="true" style={{ height: `${range().top}px`, flex: "none" }} />
      <For each={visibleRows()}>{(row) => row.kind === "hunk"
        ? <div class="diff-hunk" ref={(element) => observeRow(row, element)} style={{ "min-height": `${measuredHeights()[row.id] ?? 24}px` }}><Icon name="chevron-down" size={12} /><code>{row.header}</code></div>
        : splitRow(row, side)}</For>
      <div aria-hidden="true" style={{ height: `${range().bottom}px`, flex: "none" }} />
      </div>
    </div>
  );

  return (
    <section class="review-diff" aria-label="Diff viewer">
      <header class="diff-file-header">
        <div class="diff-file-name">
          <Icon name="file" size={14} />
          <code>{ws.selectedFile()?.path ?? "No file selected"}</code>
          <Show when={props.visualMode}><span class="diff-mode" aria-live="polite">VISUAL</span></Show>
          <Show when={ws.selectedFile()?.oldPath}>
            <span class="diff-renamed">renamed from {ws.selectedFile()?.oldPath}</span>
          </Show>
        </div>
        <div class="diff-file-actions">
          <Button size="sm" variant={ws.active()?.mode === "split" ? "primary" : "secondary"} onClick={() => ws.setMode("split")}>Split</Button>
          <Button size="sm" variant={ws.active()?.mode === "unified" ? "primary" : "secondary"} onClick={() => ws.setMode("unified")}>Unified</Button>
          <Button size="sm" variant="secondary" onClick={ws.toggleWhitespace}>{ws.active()?.hideWhitespace ? "Show WS" : "Hide WS"}</Button>
          <Button size="sm" variant="secondary" onClick={() => ws.toggleViewed()}>{ws.active()?.viewed.has(ws.selectedFile()?.path ?? "") ? "Unview" : "Viewed"} <kbd>x</kbd></Button>
        </div>
      </header>
      <Show when={diff()?.file}>
        <div class="diff-column-labels"><span classList={{ "side-active": ws.active()?.selectedLine?.side === "LEFT" }}>Original · LEFT (h)</span><span classList={{ "side-active": ws.active()?.selectedLine?.side === "RIGHT" }}>{ws.selectedFile()?.path} · RIGHT (l)</span></div>
      </Show>
      <div class={`diff-rows ${mode() === "unified" ? "unified" : "diff-split has-split-panes"}`} ref={list}>
        <Show when={!diff.loading} fallback={<div class="diff-loading"><Spinner size={20} label="Loading diff" /></div>}>
          <Show when={diff()?.patch} fallback={<EmptyState title="No text diff" description="Binary, large, or unavailable patches are not rendered as text." />}>
            <Show when={mode() === "split"} fallback={<>
              <div aria-hidden="true" style={{ height: `${range().top}px`, flex: "none" }} />
              <For each={visibleRows()}>
                {(row) => row.kind === "hunk" ? (
                  <div class="diff-hunk" id={row.id} ref={(element) => observeRow(row, element)}><Icon name="chevron-down" size={12} /><code>{row.header}</code></div>
                ) : (
                  <div class="diff-inline-item" ref={(element) => observeRow(row, element)}>
                    <div class={`diff-row ${row.kind} ${selectedRow(row, currentSelectedLine()) ? "selected" : ""}`} id={row.id} data-row-id={row.id} onClick={(event) => selectRow(row, event.shiftKey)}>
                      <LineNumber cell={row.left} side="LEFT" path={ws.selectedFile()?.path ?? ""} selectedLine={currentSelectedLine()} comments={comments()} />
                      <LineNumber cell={row.right} side="RIGHT" path={ws.selectedFile()?.path ?? ""} selectedLine={currentSelectedLine()} comments={comments()} />
                      <DiffCode cell={row.right ?? row.left} language={language()} theme={props.theme} colorTheme={props.colorTheme} />
                    </div>
                    <Show when={editorForRow(row) || commentsForRow(row).length > 0}>
                      <div class="diff-inline-feedback unified-feedback">
                        <Show when={editorForRow(row)}><InlineCommentEditor onSave={props.onSaveComment} onCancel={props.onCancelComment} /></Show>
                        <For each={commentsForRow(row)}>{(comment) => <InlineCommentThread comment={comment.comment} replies={comment.children} onEdit={props.onEditComment} onDelete={props.onDeleteComment} />}</For>
                      </div>
                    </Show>
                  </div>
                )}
              </For>
              <div aria-hidden="true" style={{ height: `${range().bottom}px`, flex: "none" }} />
            </>}>
              <div class="diff-split-panes">{splitPane("LEFT")}{splitPane("RIGHT")}</div>
            </Show>
          </Show>
        </Show>
      </div>
      <Show when={mode() === "split"}>
        <div class="diff-horizontal-scrollbars" aria-label="Synchronized horizontal scrollbars">
          <div class="diff-horizontal-scrollbar" aria-label="Original horizontal scrollbar" ref={(element) => setupHorizontalBar("LEFT", element)}><div /></div>
          <div class="diff-horizontal-scrollbar" aria-label="New horizontal scrollbar" ref={(element) => setupHorizontalBar("RIGHT", element)}><div /></div>
        </div>
      </Show>
    </section>
  );
}
