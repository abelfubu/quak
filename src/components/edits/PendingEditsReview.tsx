import { createEffect, createMemo, createSignal, For, on, onMount, Show } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { Badge, Button, Icon, IconButton, Kbd } from "../ui";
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
  const sql = createMemo(() => buildTransactionSql(batch()));
  const rowsAffected = createMemo(() => new Set(batch().map((edit) => JSON.stringify(edit.pkValue))).size);

  function discardActive() {
    const edit = batch()[activeIndex()];
    if (!edit) return;
    edits.discard(edit.id);
    toast.success(`Discarded ${edit.table}.${edit.column}`);
    setFeedback(`Discarded ${edit.pkValue}.${edit.column}`);
    if (!batch().length) {
      ws.closeTab(props.tabId);
      return;
    }
    setActiveIndex((index) => Math.max(0, Math.min(index, batch().length - 1)));
  }

  async function copySql() {
    if (!batch().length) return;
    try {
      await navigator.clipboard.writeText(sql());
      toast.success("Copied transaction SQL");
    } catch {
      toast.error("Clipboard is unavailable");
    }
  }

  async function commitAll() {
    const pending = batch();
    if (!pending.length || committing()) return;
    setCommitting(true);
    try {
      await invoke<number>("apply_edits", {
        id: props.connId,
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
      edits.discardMany(pending.map((edit) => edit.id));
      setFeedback(`Committed ${pending.length} edits`);
      ws.requestTableRefresh();
    } catch (err) {
      // Keep every staged edit on failure so nothing is lost.
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setCommitting(false);
    }
  }

  createEffect(() => {
    if (activeIndex() >= batch().length) setActiveIndex(Math.max(0, batch().length - 1));
    ws.setStatus({
      feedback: batch().length ? `${batch().length} edits staged · ${feedback()}` : feedback(),
      position: `${batch().length} edits`,
    });
  });

  onMount(() => {
    keys.setScope("edits");
    root?.focus();
  });

  createEffect(on(
    () => ws.state.focusRequest,
    (request) => {
      if (request.section === "editor" && ws.state.activeTabId === props.tabId) root?.focus();
    },
  ));

  useRegisterCommands(
    { id: "edits.next", title: "Next edit", group: "Edits", keys: "j", scope: "edits", run: () => { setActiveIndex((i) => Math.min(batch().length - 1, i + 1)); } },
    { id: "edits.previous", title: "Previous edit", group: "Edits", keys: "k", scope: "edits", run: () => { setActiveIndex((i) => Math.max(0, i - 1)); } },
    { id: "edits.arrow-next", title: "Next edit (arrow)", group: "Edits", keys: "ArrowDown", scope: "edits", hint: false, run: () => { setActiveIndex((i) => Math.min(batch().length - 1, i + 1)); } },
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
          <Badge variant="warning" mono>{batch().length}</Badge>
        </div>
        <div class="edits-staged-table">
          <span>{props.schema}.{props.table}</span>
          <span>{batch().length} cells</span>
        </div>
        <div class="edits-transaction">
          <span class="edits-overline">Transaction</span>
          <dl>
            <div><dt>Isolation</dt><dd>READ COMMITTED</dd></div>
            <div><dt>Rows affected</dt><dd class="edits-accent">{rowsAffected()} rows</dd></div>
            <div><dt>Safety</dt><dd>PK-scoped</dd></div>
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
                <For each={batch()}>
                  {(edit, index) => (
                    <tr
                      class={index() === activeIndex() ? "edits-row-active" : ""}
                      aria-selected={index() === activeIndex()}
                      onClick={() => setActiveIndex(index())}
                    >
                      <td class="edits-index">{index() + 1}</td>
                      <td>{edit.pkColumn} = {formatCell(edit.pkValue)}</td>
                      <td class="edits-accent">{edit.column}<span class="edits-column-type">{edit.dataType}</span></td>
                      <td class="edits-previous">{formatCell(edit.original)}</td>
                      <td class="edits-new">{formatCell(edit.value)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
              <Show when={!batch().length}>
                <tr><td colspan="5" class="edits-empty">No pending cell edits</td></tr>
              </Show>
            </table>
          </div>
      </main>

      <Show when={showSql()}>
        <aside class="edits-sql-pane" aria-label="SQL Diff Preview">
          <header class="edits-sql-header">
            <div>
              <span class="edits-overline">Generated SQL</span>
              <p>{batch().length} statements</p>
            </div>
            <IconButton icon="close" size="sm" label="Hide SQL diff preview" onClick={() => setShowSql(false)} />
          </header>
          <div class="edits-sql-body"><pre>{sql()}</pre></div>
        </aside>
      </Show>
    </section>
  );
}
