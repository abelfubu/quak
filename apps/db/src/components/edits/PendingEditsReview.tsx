import { createEffect, createMemo, createSignal, For, on, onMount, Show } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { Badge, Button, Icon, IconButton, Kbd } from "@quak/ui";
import { buildTransactionSql } from "../../lib/edits";
import { formatCell } from "../../lib/sql";
import { toast } from "../../lib/toast";
import { useRegisterCommands } from "../../lib/commands/registry";
import { useKeybinds } from "../../lib/keybinds/manager";
import { useWorkspace } from "../../stores/workspace";
import { useEdits } from "../../stores/edits";
import "./PendingEditsReview.css";

export interface PendingEditsReviewProps {
  tabId: string;
  connId: string;
  schema: string;
  table: string;
}

/** Transaction review screen from .ai/design/pending_edits_review. */
export function PendingEditsReview(props: PendingEditsReviewProps) {
  const ws = useWorkspace();
  const keys = useKeybinds();
  const edits = useEdits();
  const [activeIndex, setActiveIndex] = createSignal(0);
  const [showSql, setShowSql] = createSignal(true);
  const [committing, setCommitting] = createSignal(false);
  const [feedback, setFeedback] = createSignal("Transaction ready");
  let root: HTMLElement | undefined;

  const ref = () => ({ connId: props.connId, schema: props.schema, table: props.table });
  const batch = createMemo(() => edits.forTable(ref()));
  const deletions = createMemo(() => edits.deletionsForTable(ref()));
  const insertions = createMemo(() => edits.insertionsForTable(ref()));
  const changes = createMemo(() => [
    ...batch().map((edit) => ({ ...edit, kind: "update" as const })),
    ...deletions().map((input) => ({ ...input, kind: "delete" as const })),
    ...insertions().map((input) => ({ ...input, kind: "insert" as const })),
  ]);
  const sql = createMemo(() => buildTransactionSql(batch(), deletions(), insertions()));
  const rowsAffected = createMemo(() => insertions().length + new Set(changes().filter((change) => change.kind !== "insert").map((change) => JSON.stringify(change.pkValue))).size);

  function discardActive() {
    const change = changes()[activeIndex()];
    if (!change) return;
    edits.discard(change.id);
    const label = change.kind === "delete" ? "row deletion" : change.kind === "insert" ? "new row" : `${change.table}.${change.column}`;
    toast.success(`Discarded ${label}`);
    setFeedback(`Discarded ${label}`);
    if (!changes().length) {
      ws.closeTab(props.tabId);
      return;
    }
    setActiveIndex((index) => Math.max(0, Math.min(index, changes().length - 1)));
  }

  async function copySql() {
    if (!changes().length) return;
    try {
      await navigator.clipboard.writeText(sql());
      toast.success("Copied transaction SQL");
    } catch {
      toast.error("Clipboard is unavailable");
    }
  }

  async function commitAll() {
    const pending = batch();
    const pendingDeletes = deletions();
    const pendingInserts = insertions();
    const submitted = [...pending, ...pendingDeletes, ...pendingInserts];
    const totalChanges = submitted.length;
    if ((!pending.length && !pendingDeletes.length && !pendingInserts.length) || committing()) return;
    setCommitting(true);
    try {
      await invoke<number>("apply_edits", {
        id: props.connId,
        inserts: pendingInserts.map((input) => ({
          schema: input.schema,
          table: input.table,
          values: input.values,
        })),
        deletions: pendingDeletes.map((input) => ({
        schema: input.schema,
        table: input.table,
        pkColumn: input.pkColumn,
        pkValue: input.pkValue,
      })),
      edits: pending.map((edit) => ({
          schema: edit.schema,
          table: edit.table,
          pkColumn: edit.pkColumn,
          pkValue: edit.pkValue,
          column: edit.column,
          dataType: edit.dataType,
          value: edit.value,
        })),
      });
      edits.discardCommitted(submitted);
      for (const tab of ws.state.tabs) {
        const table = tab.tableRef;
        if (tab.kind === "table" && table && table.connId === props.connId && table.schema === props.schema && table.table === props.table) {
          ws.markDirty(tab.id, Boolean(
            edits.forTable(table).length + edits.deletionsForTable(table).length + edits.insertionsForTable(table).length,
          ));
        }
      }
      setFeedback(`Committed ${totalChanges} changes`);
      ws.requestTableRefresh();
    } catch (err) {
      // Keep every staged edit on failure so nothing is lost.
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setCommitting(false);
    }
  }

  createEffect(() => {
    if (activeIndex() >= changes().length) setActiveIndex(Math.max(0, changes().length - 1));
    ws.setStatus({
      feedback: changes().length ? `${changes().length} changes staged · ${feedback()}` : feedback(),
      position: `${changes().length} changes`,
    });
  });

  onMount(() => {
    keys.setScope("edits");
    root?.focus();
  });

  createEffect(on(
    () => ws.state.focusRequest.id,
    () => {
      if (ws.state.focusRequest.section === "editor" && ws.state.activeTabId === props.tabId) root?.focus();
    },
  ));

  useRegisterCommands(
    { id: "edits.next", title: "Next edit", group: "Edits", keys: "j", scope: "edits", run: () => { setActiveIndex((i) => Math.min(changes().length - 1, i + 1)); } },
    { id: "edits.previous", title: "Previous edit", group: "Edits", keys: "k", scope: "edits", run: () => { setActiveIndex((i) => Math.max(0, i - 1)); } },
    { id: "edits.arrow-next", title: "Next edit (arrow)", group: "Edits", keys: "ArrowDown", scope: "edits", hint: false, run: () => { setActiveIndex((i) => Math.min(changes().length - 1, i + 1)); } },
    { id: "edits.arrow-previous", title: "Previous edit (arrow)", group: "Edits", keys: "ArrowUp", scope: "edits", hint: false, run: () => { setActiveIndex((i) => Math.max(0, i - 1)); } },
    { id: "edits.discard", title: "Discard selected edit", group: "Edits", keys: "x", scope: "edits", run: discardActive },
    { id: "edits.commit", title: "Commit all edits", group: "Edits", keys: "Enter", scope: "edits", run: commitAll },
    { id: "edits.copy-sql", title: "Copy transaction SQL", group: "Edits", keys: "ys", scope: "edits", run: copySql },
    { id: "edits.toggle-sql", title: "Toggle SQL diff", group: "Edits", keys: "p", scope: "edits", run: () => { setShowSql((visible) => !visible); } },
  );

  return (
    <section
      ref={root}
      class="edits-review"
      classList={{ "edits-review-no-sql": !showSql() }}
      tabIndex={0}
      aria-label="Pending edits review"
      onFocusIn={() => keys.setScope("edits")}
      onClick={(event) => {
        keys.setScope("edits");
        event.stopPropagation();
      }}
    >
      <aside class="edits-staged-pane">
        <div class="edits-staged-header">
          <span class="edits-overline">Staged changes</span>
          <Badge variant="warning" mono>{changes().length}</Badge>
        </div>
        <div class="edits-staged-table">
          <span>{props.schema}.{props.table}</span>
          <span>{changes().length} changes</span>
        </div>
        <div class="edits-transaction">
          <span class="edits-overline">Transaction</span>
          <dl>
            <div><dt>Isolation</dt><dd>READ COMMITTED</dd></div>
            <div><dt>Rows affected</dt><dd class="edits-accent">{rowsAffected()} rows</dd></div>
            <div><dt>Safety</dt><dd>Transactional</dd></div>
          </dl>
        </div>
      </aside>

      <main class="edits-main">
        <div class="edits-tab-bar">
          <span class="edits-pending-tab"><Icon name="edit" size={14} /> {props.schema}.{props.table} • pending</span>
          <span class="edits-transaction-label">Wrapped in BEGIN / COMMIT</span>
        </div>
        <div class="edits-toolbar">
          <div class="edits-toolbar-group">
            <Button variant="primary" size="sm" loading={committing()} onClick={commitAll}>
              Commit all <Kbd keys="⏎" />
            </Button>
            <Button variant="secondary" size="sm" onClick={discardActive}>
              Discard <Kbd keys="x" />
            </Button>
          </div>
          <div class="edits-toolbar-group">
            <Button variant="secondary" size="sm" icon="copy" onClick={copySql}>
              Copy SQL <Kbd keys="ys" />
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setShowSql((visible) => !visible)}>
              SQL Diff <Kbd keys="p" />
            </Button>
          </div>
        </div>

        <div class="edits-table-wrap">
            <table class="edits-table">
              <thead>
                <tr><th>#</th><th>Row PK</th><th>Column</th><th>Previous</th><th>New Value</th></tr>
              </thead>
              <tbody>
                <For each={changes()}>
                  {(edit, index) => (
                    <tr
                      class={index() === activeIndex() ? "edits-row-active" : ""}
                      aria-selected={index() === activeIndex()}
                      onClick={() => setActiveIndex(index())}
                    >
                      <td class="edits-index">{index() + 1}</td>
                      <td>{edit.kind === "insert" ? "NEW ROW" : `${edit.pkColumn} = ${formatCell(edit.pkValue)}`}</td>
                      <td class="edits-accent">
                        {edit.kind === "delete" ? <Badge variant="error">ROW DELETE</Badge> : edit.kind === "insert" ? <Badge variant="success">ROW INSERT</Badge> : <>{edit.column}<span class="edits-column-type">{edit.dataType}</span></>}
                      </td>
                      <td class="edits-previous">{edit.kind === "delete" ? "Entire row" : edit.kind === "insert" ? "—" : formatCell(edit.original)}</td>
                      <td class="edits-new">{edit.kind === "delete" ? "DELETE" : edit.kind === "insert" ? edit.values.map((value) => `${value.column}=${formatCell(value.value)}`).join(", ") || "DEFAULT VALUES" : formatCell(edit.value)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
              <Show when={!changes().length}>
                <tr><td colspan="5" class="edits-empty">No pending changes</td></tr>
              </Show>
            </table>
          </div>
      </main>

      <Show when={showSql()}>
        <aside class="edits-sql-pane" aria-label="SQL Diff Preview">
          <header class="edits-sql-header">
            <div>
              <span class="edits-overline">Generated SQL</span>
              <p>{changes().length} statements</p>
            </div>
            <IconButton icon="close" size="sm" label="Hide SQL diff preview" onClick={() => setShowSql(false)} />
          </header>
          <div class="edits-sql-body"><pre>{sql()}</pre></div>
        </aside>
      </Show>
    </section>
  );
}
