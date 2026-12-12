import { createSignal, For, onMount, Show } from "solid-js";
import { Button, cx, Kbd, Tabs } from "@quak/ui";
import {
  formatBuffers,
  formatPlanMs,
  type PlanNode,
  type QueryPlan as PlanData,
} from "../../lib/queryPlan";
import { formatRows } from "../../lib/format";
import { useKeybinds } from "../../lib/keybinds/manager";
import { useRegisterCommands } from "../../lib/commands/registry";
import { useWorkspace } from "../../stores/workspace";
import { toast } from "../../lib/toast";
import "./QueryPlan.css";

export interface QueryPlanProps {
  plan: PlanData;
  onRerun: () => void;
  onBack: () => void;
  ref?: (handle: { focus: () => void }) => void;
}

type PlanView = "tree" | "json";

/** Execution plan tree + raw JSON view with Vim navigation. */
export function QueryPlan(props: QueryPlanProps) {
  const keys = useKeybinds();
  const ws = useWorkspace();
  const [view, setView] = createSignal<PlanView>("tree");
  const [selected, setSelected] = createSignal(0);
  let root!: HTMLElement;

  const nodes = () => props.plan.nodes;
  const focus = () => {
    root.focus();
    keys.setScope("query-plan");
  };

  function select(index: number) {
    const list = nodes();
    if (!list.length) return;
    const i = Math.max(0, Math.min(index, list.length - 1));
    setSelected(i);
    const node = list[i];
    // Shallow copy: the store merges into the previously selected object,
    // which would otherwise mutate plan.nodes in place.
    ws.selectPlanNode({ ...node });
    ws.setStatus({ position: `Node ${i + 1}/${list.length} • ${node.nodeType}` });
    root
      .querySelector(`[data-node-id="${node.id}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }

  async function copyPlan() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(props.plan.raw, null, 2));
      ws.setStatus({ feedback: "Copied plan JSON" });
    } catch {
      toast.error("Clipboard is unavailable");
    }
  }

  function openInspector() {
    ws.setInspectorTab("plan");
    ws.requestFocus("inspector");
  }

  props.ref?.({ focus });
  onMount(() => select(0));

  useRegisterCommands(
    { id: "query-plan.down", title: "Next plan node", group: "Query plan", keys: "j", scope: "query-plan", hint: false, run: () => select(selected() + 1) },
    { id: "query-plan.up", title: "Previous plan node", group: "Query plan", keys: "k", scope: "query-plan", hint: false, run: () => select(selected() - 1) },
    { id: "query-plan.down-arrow", title: "Next plan node", group: "Query plan", keys: "ArrowDown", scope: "query-plan", hint: false, run: () => select(selected() + 1) },
    { id: "query-plan.up-arrow", title: "Previous plan node", group: "Query plan", keys: "ArrowUp", scope: "query-plan", hint: false, run: () => select(selected() - 1) },
    { id: "query-plan.first", title: "First plan node", group: "Query plan", keys: "g", scope: "query-plan", hint: false, run: () => select(0) },
    { id: "query-plan.last", title: "Last plan node", group: "Query plan", keys: "G", scope: "query-plan", hint: false, run: () => select(nodes().length - 1) },
    { id: "query-plan.tree", title: "Show plan tree", group: "Query plan", keys: "1", scope: "query-plan", run: () => { setView("tree"); } },
    { id: "query-plan.json", title: "Show raw plan JSON", group: "Query plan", keys: "2", scope: "query-plan", run: () => { setView("json"); } },
    { id: "query-plan.copy", title: "Copy plan JSON", group: "Query plan", keys: "yp", scope: "query-plan", run: () => copyPlan() },
    { id: "query-plan.inspector", title: "Open plan node inspector", group: "Query plan", keys: "p", scope: "query-plan", run: openInspector },
    { id: "query-plan.back", title: "Back to SQL editor", group: "Query plan", keys: "Escape", scope: "query-plan", run: () => props.onBack() },
  );

  const pctText = (node: PlanNode) =>
    node.percent === null ? "—" : `${Math.round(node.percent)}%`;

  return (
    <section
      ref={root}
      class="query-plan"
      aria-label="Query plan"
      tabindex="-1"
      onFocusIn={() => keys.setScope("query-plan")}
      onClick={(event) => {
        keys.setScope("query-plan");
        event.stopPropagation();
      }}
    >
      <header class="query-plan-toolbar">
        <Tabs
          size="sm"
          tabs={[
            { id: "tree", label: "Plan Tree", icon: "list" },
            { id: "json", label: "Raw JSON", icon: "code" },
          ]}
          active={view()}
          onChange={(id) => setView(id as PlanView)}
        />
        <div class="query-plan-actions">
          <Button variant="primary" size="sm" icon="refresh" onClick={props.onRerun}>
            Re-run <Kbd keys="Enter" size="sm" variant="inverted" />
          </Button>
          <Button variant="tonal" size="sm" icon="copy" onClick={() => void copyPlan()}>
            Copy Plan <Kbd keys="yp" size="sm" />
          </Button>
          <Button variant="tonal" size="sm" icon="eye" onClick={openInspector}>
            Inspector <Kbd keys="p" size="sm" />
          </Button>
        </div>
      </header>

      <Show
        when={view() === "tree"}
        fallback={<pre class="query-plan-json">{JSON.stringify(props.plan.raw, null, 2)}</pre>}
      >
        <div class="query-plan-tree">
          <table>
            <thead>
              <tr>
                <th scope="col">Operator / Relation</th>
                <th scope="col" class="query-plan-col-time">Time</th>
                <th scope="col" class="query-plan-col-rows">Rows</th>
                <th scope="col" class="query-plan-col-buffers">Buffers</th>
              </tr>
            </thead>
            <tbody>
              <For each={nodes()}>
                {(node) => (
                  <tr
                    data-node-id={node.id}
                    aria-selected={node.id === selected()}
                    class={cx("query-plan-row", node.id === selected() && "query-plan-row-active")}
                    onClick={() => select(node.id)}
                  >
                    <td>
                      <div class="query-plan-op" style={{ "padding-left": `${node.depth * 18}px` }}>
                        <div class="query-plan-op-line">
                          <Show when={node.depth > 0}>
                            <span class="query-plan-branch">└─</span>
                          </Show>
                          <span
                            class={cx(
                              "query-plan-op-name",
                              (node.id === selected() || node.id === props.plan.hotspotId) &&
                                "query-plan-op-hot",
                            )}
                          >
                            {node.nodeType}
                          </span>
                          <Show when={node.relation}>
                            <span class="query-plan-relation">on {node.relation}</span>
                          </Show>
                          <Show when={node.id === props.plan.hotspotId}>
                            <span class="query-plan-hotspot">{pctText(node)}</span>
                          </Show>
                        </div>
                        <Show when={node.details.length > 0}>
                          <span class="query-plan-detail">{node.details[0]}</span>
                        </Show>
                      </div>
                    </td>
                    <td>
                      <div class="query-plan-time">
                        <span>
                          {formatPlanMs(node.exclusiveMs)}{" "}
                          <span class="query-plan-pct">({pctText(node)})</span>
                        </span>
                        <div class="query-plan-bar">
                          <div style={{ width: `${node.percent ?? 0}%` }} />
                        </div>
                      </div>
                    </td>
                    <td class="query-plan-rows">
                      {node.actualRows !== null ? formatRows(node.actualRows) : "—"}
                    </td>
                    <td class="query-plan-buffers">{formatBuffers(node.buffers)}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </section>
  );
}
