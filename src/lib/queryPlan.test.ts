import { describe, expect, it } from "vitest";
import {
  formatBuffers,
  formatPlanMs,
  parseQueryPlan,
} from "./queryPlan";

/** Mirrors real `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` output. */
const ANALYZE_PLAN = [
  {
    Plan: {
      "Node Type": "Hash Join",
      "Parent Relationship": "Outer",
      "Join Type": "Inner",
      "Startup Cost": 22.5,
      "Total Cost": 110.4,
      "Plan Rows": 1120,
      "Plan Width": 40,
      "Actual Startup Time": 0.31,
      "Actual Total Time": 18.18,
      "Actual Rows": 1142,
      "Actual Loops": 1,
      "Hash Cond": "(o.subscription_id = s.id)",
      "Shared Hit Blocks": 1420,
      "Shared Read Blocks": 12,
      "Plans": [
        {
          "Node Type": "Seq Scan",
          "Relation Name": "orders",
          "Alias": "o",
          "Actual Total Time": 12.84,
          "Actual Rows": 11420,
          "Plan Rows": 11200,
          "Actual Loops": 1,
          Filter: "(status = 'captured'::text)",
          "Rows Removed by Filter": 3400,
          "Shared Hit Blocks": 984,
          "Shared Read Blocks": 12,
        },
        {
          "Node Type": "Hash",
          "Actual Total Time": 1.12,
          "Actual Rows": 1142,
          "Plan Rows": 1142,
          "Actual Loops": 1,
          "Buckets": 2048,
          "Shared Hit Blocks": 436,
          Plans: [
            {
              "Node Type": "Seq Scan",
              "Relation Name": "subscriptions",
              "Actual Total Time": 0.8,
              "Actual Rows": 1142,
              "Plan Rows": 1142,
              "Actual Loops": 1,
              "Shared Hit Blocks": 436,
            },
          ],
        },
      ],
    },
    "Planning Time": 0.42,
    "Execution Time": 18.6,
  },
];

describe("parseQueryPlan", () => {
  it("flattens the plan tree into preorder nodes with ids and depth", () => {
    const plan = parseQueryPlan(ANALYZE_PLAN);
    expect(plan.nodeCount).toBe(4);
    expect(plan.nodes.map((n) => n.id)).toEqual([0, 1, 2, 3]);
    expect(plan.nodes.map((n) => n.nodeType)).toEqual(["Hash Join", "Seq Scan", "Hash", "Seq Scan"]);
    expect(plan.nodes.map((n) => n.depth)).toEqual([0, 1, 1, 2]);
    expect(plan.root).toBe(plan.nodes[0]);
  });

  it("builds labels from Node Type + Relation Name", () => {
    const plan = parseQueryPlan(ANALYZE_PLAN);
    expect(plan.nodes[0].label).toBe("Hash Join");
    expect(plan.nodes[1].label).toBe("Seq Scan on orders");
    expect(plan.nodes[3].label).toBe("Seq Scan on subscriptions");
  });

  it("computes inclusive and exclusive actual times", () => {
    const plan = parseQueryPlan(ANALYZE_PLAN);
    expect(plan.nodes[0].actualMs).toBe(18.18);
    expect(plan.nodes[0].exclusiveMs).toBeCloseTo(18.18 - 12.84 - 1.12);
    expect(plan.nodes[1].exclusiveMs).toBe(12.84);
  });

  it("clamps exclusive time at 0 when children exceed the parent", () => {
    const plan = parseQueryPlan([
      {
        Plan: {
          "Node Type": "Limit",
          "Actual Total Time": 1,
          "Actual Rows": 1,
          Plans: [{ "Node Type": "Seq Scan", "Actual Total Time": 5, "Actual Rows": 10 }],
        },
        "Execution Time": 6,
      },
    ]);
    expect(plan.nodes[0].exclusiveMs).toBe(0);
  });

  it("captures rows, loops, and percentage of root execution", () => {
    const plan = parseQueryPlan(ANALYZE_PLAN);
    const seq = plan.nodes[1];
    expect(seq.actualRows).toBe(11420);
    expect(seq.plannedRows).toBe(11200);
    expect(seq.loops).toBe(1);
    expect(seq.percent).toBeCloseTo((12.84 / 18.6) * 100);
    expect(plan.nodes[0].percent).toBeCloseTo(((18.18 - 12.84 - 1.12) / 18.6) * 100);
  });

  it("collects buffer stats per node and totals from the root", () => {
    const plan = parseQueryPlan(ANALYZE_PLAN);
    expect(plan.nodes[1].buffers).toEqual({ sharedHit: 984, sharedRead: 12, tempRead: 0, tempWritten: 0 });
    expect(plan.totalBuffers).toEqual({ sharedHit: 1420, sharedRead: 12, tempRead: 0, tempWritten: 0 });
  });

  it("extracts useful details and skips structural keys", () => {
    const plan = parseQueryPlan(ANALYZE_PLAN);
    expect(plan.nodes[0].details).toContain("Join Type: Inner");
    expect(plan.nodes[0].details).toContain("Hash Cond: (o.subscription_id = s.id)");
    expect(plan.nodes[1].details).toContain("Rows Removed by Filter: 3400");
    expect(plan.nodes[1].details.join(" ")).not.toContain("Node Type");
    expect(plan.nodes[2].details).toContain("Buckets: 2048");
  });

  it("flags the node with the highest exclusive percentage as hotspot", () => {
    const plan = parseQueryPlan(ANALYZE_PLAN);
    expect(plan.hotspotId).toBe(1); // Seq Scan on orders
  });

  it("reads planning/execution totals and keeps the raw JSON", () => {
    const plan = parseQueryPlan(ANALYZE_PLAN);
    expect(plan.planningTimeMs).toBe(0.42);
    expect(plan.executionTimeMs).toBe(18.6);
    expect(plan.raw).toBe(ANALYZE_PLAN);
  });

  it("accepts the bare entry object and the Plan object itself", () => {
    expect(parseQueryPlan(ANALYZE_PLAN[0]).nodeCount).toBe(4);
    expect(parseQueryPlan(ANALYZE_PLAN[0].Plan).nodeCount).toBe(4);
  });

  it("handles plans without ANALYZE fields without NaN", () => {
    const plan = parseQueryPlan([
      {
        Plan: {
          "Node Type": "Seq Scan",
          "Relation Name": "orders",
          "Plan Rows": 500,
          Plans: [{ "Node Type": "Index Scan", "Plan Rows": 10 }],
        },
      },
    ]);
    expect(plan.nodes).toHaveLength(2);
    for (const node of plan.nodes) {
      expect(node.actualMs).toBeNull();
      expect(node.exclusiveMs).toBeNull();
      expect(node.actualRows).toBeNull();
      expect(node.percent).toBeNull();
      expect(node.buffers).toBeNull();
      expect(Number.isNaN(node.loops)).toBe(false);
    }
    expect(plan.executionTimeMs).toBeNull();
    expect(plan.planningTimeMs).toBeNull();
    expect(plan.totalBuffers).toBeNull();
    expect(plan.hotspotId).toBeNull();
  });

  it("falls back to the root actual time when Execution Time is missing", () => {
    const plan = parseQueryPlan([
      { Plan: { "Node Type": "Result", "Actual Total Time": 3.5, "Actual Rows": 1 } },
    ]);
    expect(plan.executionTimeMs).toBe(3.5);
    expect(plan.nodes[0].percent).toBe(100);
  });

  it("returns an empty plan for invalid input", () => {
    for (const bad of [null, undefined, 42, "nope", [], [{}], { Plan: "x" }]) {
      const plan = parseQueryPlan(bad);
      expect(plan.nodes).toEqual([]);
      expect(plan.root).toBeNull();
      expect(plan.nodeCount).toBe(0);
      expect(plan.hotspotId).toBeNull();
      expect(plan.raw).toBe(bad);
    }
  });
});

describe("plan formatting helpers", () => {
  it("formats ms and dashes for missing values", () => {
    expect(formatPlanMs(18.18)).toBe("18.18 ms");
    expect(formatPlanMs(null)).toBe("—");
  });

  it("formats buffer summaries", () => {
    expect(formatBuffers({ sharedHit: 1420, sharedRead: 12, tempRead: 0, tempWritten: 0 })).toBe("hit=1,420 read=12");
    expect(formatBuffers({ sharedHit: 0, sharedRead: 0, tempRead: 4, tempWritten: 2 })).toBe("temp r=4 temp w=2");
    expect(formatBuffers({ sharedHit: 0, sharedRead: 0, tempRead: 0, tempWritten: 0 })).toBe("hit=0");
    expect(formatBuffers(null)).toBe("—");
  });
});
