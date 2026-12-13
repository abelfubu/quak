import { createMemo, createResource, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Button, EmptyState, highlightCode, Icon, Spinner, Textarea } from "@quak/ui";
import { commentAnchorIncludes, normalizeCommentAnchor, type ReviewComment, type ReviewCommentAnchor, type ReviewSide } from "@quak/review-core";
import { languageForPath, parseDiff, type DiffCell } from "../lib/diff";
import { canManageReviewComment, useReviewWorkspace, type ReviewTab } from "../stores/review";

type DiffRow = ReturnType<typeof parseDiff>[number];

function tabComments(tab: ReviewTab | undefined): ReviewComment[] {
  return tab ? [...(tab.session?.comments ?? []), ...tab.comments] : [];
}

function commentLineLabel(anchor: ReviewCommentAnchor): string {
  const normalized = normalizeCommentAnchor(anchor);
  const side = normalized.side === "LEFT" ? "Original" : "New";
  const start = normalized.startLine ?? normalized.line;
  return start === normalized.line ? `${side} line ${start}` : `${side} lines ${start}–${normalized.line}`;
}

function DiffCode(props: { cell?: DiffCell; language: string; theme: "dark" | "light" }) {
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
    () => shouldHighlight() && props.cell ? { source: props.cell.text, language: props.language, theme: props.theme } : null,
    ({ source, language, theme }) => highlightCode(source || " ", language, theme),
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

function InlineCommentThread(props: { comment: ReviewComment; onEdit: (id: string) => void; onDelete: (id: string) => void }) {
  const ws = useReviewWorkspace();
  const manageable = () => canManageReviewComment(ws.active(), props.comment);
  return (
    <article class="review-comment" data-comment-id={props.comment.id} tabIndex={0} aria-label={`${props.comment.state} comment at line ${props.comment.line}`}>
      <header><span>{commentLineLabel(props.comment)}</span><span class={`review-comment-pending ${props.comment.state}`}>{props.comment.state === "pending" ? "Pending" : `${props.comment.author ? `@${props.comment.author} · ` : ""}${props.comment.state === "outdated" ? "Outdated" : "Submitted"}`}</span></header>
      <p>{props.comment.body}</p>
      <Show when={manageable()}>
        <footer>
          <Button variant="ghost" size="sm" onClick={() => props.onEdit(props.comment.id)}>Edit <kbd>e</kbd></Button>
          <Button variant="ghost" size="sm" onClick={() => props.onDelete(props.comment.id)}>Delete <kbd>⇧⌫</kbd></Button>
        </footer>
      </Show>
    </article>
  );
}

export function DiffViewer(props: { theme: "dark" | "light"; visualMode: boolean; onSaveComment: () => void; onCancelComment: () => void; onEditComment: (id: string) => void; onDeleteComment: (id: string) => void }) {
  const ws = useReviewWorkspace();
  const source = () => {
    const tab = ws.active();
    const file = ws.selectedFile();
    return tab?.session && file ? `${tab.id}:${file.path}` : null;
  };
  const [diff] = createResource(source, () => ws.loadDiff());
  const mode = createMemo(() => ws.active()?.mode);
  const hideWhitespace = createMemo(() => ws.active()?.hideWhitespace);
  const rows = createMemo(() => parseDiff(diff()?.patch ?? "", mode(), hideWhitespace()));
  const language = () => languageForPath(ws.selectedFile()?.path ?? "");
  const selectRow = (row: DiffRow, extend = false) => {
    const cell = row.right ?? row.left;
    const file = ws.selectedFile();
    if (cell && file) ws.selectLine({ path: file.path, side: row.right ? "RIGHT" : "LEFT", line: cell.line }, extend);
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
  const commentsForRow = (row: DiffRow, side?: ReviewSide) => comments().filter((comment) =>
    comment.id !== editingCommentId() && (!side || comment.side === side) && matchesRow(comment, row)) ?? [];
  const editorForRow = (row: DiffRow, side?: ReviewSide) => {
    const target = commentTarget();
    return !!target && (!side || target.side === side) && matchesRow(target, row);
  };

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
      <div class={`diff-rows ${mode() === "unified" ? "unified" : "diff-split"}`}>
        <Show when={!diff.loading} fallback={<div class="diff-loading"><Spinner size={20} label="Loading diff" /></div>}>
          <Show when={diff()?.patch} fallback={<EmptyState title="No text diff" description="Binary, large, or unavailable patches are not rendered as text." />}>
            <For each={rows()}>
              {(row) => row.kind === "hunk" ? (
                <div class="diff-hunk" id={row.id}><Icon name="chevron-down" size={12} /><code>{row.header}</code></div>
              ) : (
                <div class="diff-inline-item">
                  <div class={`diff-row ${row.kind} ${selectedRow(row, currentSelectedLine()) ? `selected ${currentSelectedLine()?.side === "RIGHT" ? "right-active" : "left-active"}` : ""}`} id={row.id} onClick={(event) => selectRow(row, event.shiftKey)}>
                    <Show when={mode() === "split"} fallback={
                      <>
                        <LineNumber cell={row.left} side="LEFT" path={ws.selectedFile()?.path ?? ""} selectedLine={currentSelectedLine()} comments={comments()} />
                        <LineNumber cell={row.right} side="RIGHT" path={ws.selectedFile()?.path ?? ""} selectedLine={currentSelectedLine()} comments={comments()} />
                        <DiffCode cell={row.right ?? row.left} language={language()} theme={props.theme} />
                      </>
                    }>
                      <LineNumber cell={row.left} side="LEFT" path={ws.selectedFile()?.path ?? ""} selectedLine={currentSelectedLine()} comments={comments()} />
                      <DiffCode cell={row.left} language={language()} theme={props.theme} />
                      <LineNumber cell={row.right} side="RIGHT" path={ws.selectedFile()?.path ?? ""} selectedLine={currentSelectedLine()} comments={comments()} />
                      <DiffCode cell={row.right} language={language()} theme={props.theme} />
                    </Show>
                  </div>
                  <For each={mode() === "unified" ? [undefined] : (["LEFT", "RIGHT"] as const)}>
                    {(side) => (
                      <Show when={editorForRow(row, side) || commentsForRow(row, side).length > 0}>
                        <div class={`diff-inline-feedback ${side ? side.toLowerCase() : "unified-feedback"}`}>
                          <Show when={editorForRow(row, side)}>
                            <InlineCommentEditor onSave={props.onSaveComment} onCancel={props.onCancelComment} />
                          </Show>
                          <For each={commentsForRow(row, side)}>{(comment) => <InlineCommentThread comment={comment} onEdit={props.onEditComment} onDelete={props.onDeleteComment} />}</For>
                        </div>
                      </Show>
                    )}
                  </For>
                </div>
              )}
            </For>
          </Show>
        </Show>
      </div>
    </section>
  );
}
