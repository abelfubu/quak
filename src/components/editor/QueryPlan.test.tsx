// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { onMount } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryPlan } from "./QueryPlan";
import { parseQueryPlan } from "../../lib/queryPlan";
import { CommandProvider, useRegisterCommands } from "../../lib/commands/registry";
import { KeybindProvider, useKeybinds } from "../../lib/keybinds/manager";
import { PreferencesProvider } from "../../stores/preferences";
import { WorkspaceProvider, useWorkspace, type Workspace } from "../../stores/workspace";

const PLAN = parseQueryPlan([
  {
    Plan: {
      "Node Type": "Sort",
      "Actual Total Time": 18.18,
      "Actual Rows": 4,
      Plans: [
        {
          "Node Type": "Seq Scan",
          "Relation Name": "orders",
          "Actual Total Time": 12.84,
          "Actual Rows": 11420,
          Filter: "(status = 'captured')",
          "Shared Hit Blocks": 984,
        },
      ],
    },
    "Planning Time": 0.42,
    "Execution Time": 18.6,
  },
]);

let ws: Workspace;
let keys: ReturnType<typeof useKeybinds>;
let focusPlan: () => void;
const back = vi.fn();
const rerun = vi.fn();

function Harness() {
  ws = useWorkspace();
  keys = useKeybinds();
  onMount(() => focusPlan());
  useRegisterCommands({
    id: "test.noop",
    title: "Noop",
    group: "Test",
    keys: "Cmd+9",
    run: () => {},
  });
  return (
    <QueryPlan
      plan={PLAN}
      onRerun={rerun}
      onBack={back}
      ref={(handle) => { focusPlan = handle.focus; }}
    />
  );
}

function renderPlan() {
  render(() => (
    <CommandProvider>
      <PreferencesProvider>
      <KeybindProvider>
        <WorkspaceProvider>
          <Harness />
        </WorkspaceProvider>
      </KeybindProvider>
      </PreferencesProvider>
    </CommandProvider>
  ));
}

beforeEach(() => {
  back.mockClear();
  rerun.mockClear();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe("QueryPlan", () => {
  it("renders the plan tree with operator, time bar, rows, and buffers", () => {
    renderPlan();
    expect(screen.getByText("Sort")).toBeTruthy();
    expect(screen.getByText("Seq Scan")).toBeTruthy();
    expect(screen.getByText("on orders")).toBeTruthy();
    expect(screen.getByText("12.84 ms")).toBeTruthy();
    expect(screen.getByText("11.4k")).toBeTruthy();
    expect(screen.getByText("hit=984")).toBeTruthy();
    // Hotspot: Seq Scan holds the highest exclusive percentage.
    expect(screen.getByText("69%")).toBeTruthy();
  });

  it("navigates nodes with j/k and G, updating status and the workspace", async () => {
    renderPlan();
    await waitFor(() => expect(ws.state.status.position).toBe("Node 1/2 • Sort"));

    fireEvent.keyDown(document.activeElement!, { key: "j" });
    await waitFor(() => expect(ws.state.status.position).toBe("Node 2/2 • Seq Scan"));
    expect(ws.state.selectedPlanNode?.nodeType).toBe("Seq Scan");

    fireEvent.keyDown(document.activeElement!, { key: "k" });
    await waitFor(() => expect(ws.state.status.position).toBe("Node 1/2 • Sort"));

    fireEvent.keyDown(document.activeElement!, { key: "G" });
    await waitFor(() => expect(ws.state.status.position).toBe("Node 2/2 • Seq Scan"));

    fireEvent.keyDown(document.activeElement!, { key: "g" });
    await waitFor(() => expect(ws.state.status.position).toBe("Node 1/2 • Sort"));
  });

  it("selects a node on click", async () => {
    renderPlan();
    fireEvent.click(screen.getByText("Seq Scan"));
    await waitFor(() => expect(ws.state.status.position).toBe("Node 2/2 • Seq Scan"));
  });

  it("switches between tree and raw JSON with 1/2 and the tabs", async () => {
    renderPlan();
    fireEvent.keyDown(document.activeElement!, { key: "2" });
    await waitFor(() => expect(screen.queryByText("Operator / Relation")).toBeNull());
    expect(screen.getByText(/"Node Type": "Sort"/)).toBeTruthy();

    fireEvent.keyDown(document.activeElement!, { key: "1" });
    await waitFor(() => expect(screen.getByText("Operator / Relation")).toBeTruthy());

    fireEvent.click(screen.getByRole("tab", { name: /Raw JSON/i }));
    await waitFor(() => expect(screen.getByText(/"Execution Time": 18.6/)).toBeTruthy());
  });

  it("copies the raw plan JSON with yp", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPlan();
    fireEvent.keyDown(document.activeElement!, { key: "y" });
    fireEvent.keyDown(document.activeElement!, { key: "p" });
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(JSON.stringify(PLAN.raw, null, 2)));
    await waitFor(() => expect(ws.state.status.feedback).toBe("Copied plan JSON"));
  });

  it("runs the plan again from the Re-run button", () => {
    renderPlan();
    fireEvent.click(screen.getByRole("button", { name: /Re-run/i }));
    expect(rerun).toHaveBeenCalledTimes(1);
  });

  it("opens the plan inspector tab with p", async () => {
    renderPlan();
    fireEvent.keyDown(document.activeElement!, { key: "p" });
    await waitFor(() => expect(ws.state.inspectorTab).toBe("plan"));
    expect(ws.state.inspectorVisible).toBe(true);
  });

  it("returns to the editor with Escape", async () => {
    renderPlan();
    await waitFor(() => expect(keys.scope()).toBe("query-plan"));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(back).toHaveBeenCalledTimes(1));
  });

  it("exposes a focus handle that activates the query-plan scope", async () => {
    renderPlan();
    focusPlan();
    await waitFor(() => expect(keys.scope()).toBe("query-plan"));
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Query plan");
  });
});
