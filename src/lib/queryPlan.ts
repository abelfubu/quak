/**
 * PostgreSQL EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) domain model.
 *
 * PostgreSQL returns a JSON array with one entry:
 *   [{ "Plan": {...}, "Planning Time": 0.42, "Execution Time": 18.18 }]
 *
 * parseQueryPlan accepts that array (or the bare entry object) and flattens
 * the plan tree into a preorder list of PlanNodes for table rendering.
 * ANALYZE fields (Actual *, buffers) may be absent — every measured value
 * is `null` in that case, never NaN.
 */

export interface PlanNodeBuffers {
  sharedHit: number;
  sharedRead: number;
  tempRead: number;
  tempWritten: number;
}

export interface PlanNode {
  /** Preorder index (0 = root). */
  id: number;
  depth: number;
  /** Display label: Node Type + Relation Name ("Seq Scan on orders"). */
  label: string;
  nodeType: string;
  relation: string | null;
  /** Inclusive actual time in ms (children included). Null without ANALYZE. */
  actualMs: number | null;
  /** actualMs minus the sum of direct children. Clamped at 0. */
  exclusiveMs: number | null;
  actualRows: number | null;
  plannedRows: number | null;
  loops: number;
  /** exclusiveMs as a percentage of the root execution time (0–100). */
  percent: number | null;
  buffers: PlanNodeBuffers | null;
  /** Interesting planner fields ("Filter: ...", "Sort Key: ..."). */
  details: string[];
  /** The original raw node object. */
  raw: Record<string, unknown>;
}

export interface QueryPlan {
  /** Flattened preorder node list. */
  nodes: PlanNode[];
  root: PlanNode | null;
  planningTimeMs: number | null;
  executionTimeMs: number | null;
  /** Buffer totals (from the root node, which includes its children). */
  totalBuffers: PlanNodeBuffers | null;
  nodeCount: number;
  /** Id of the node with the highest exclusive-time percentage. */
  hotspotId: number | null;
  /** The original JSON value, for the raw view. */
  raw: unknown;
}

/** Raw node keys that are structural and never shown as details. */
const STRUCTURAL_KEYS = new Set([
  "Node Type",
  "Relation Name",
  "Alias",
  "Schema",
  "Plan Rows",
  "Plan Width",
  "Actual Rows",
  "Actual Loops",
  "Actual Startup Time",
  "Actual Total Time",
  "Startup Cost",
  "Total Cost",
  "Plans",
  "Parent Relationship",
  "Parallel Aware",
  "Async Capable",
  "Database",
  "Shared Hit Blocks",
  "Shared Read Blocks",
  "Shared Dirtied Blocks",
  "Shared Written Blocks",
  "Local Hit Blocks",
  "Local Read Blocks",
  "Local Dirtied Blocks",
  "Local Written Blocks",
  "Temp Read Blocks",
  "Temp Written Blocks",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function buffersOf(raw: Record<string, unknown>): PlanNodeBuffers | null {
  const sharedHit = num(raw["Shared Hit Blocks"]);
  const sharedRead = num(raw["Shared Read Blocks"]);
  const tempRead = num(raw["Temp Read Blocks"]);
  const tempWritten = num(raw["Temp Written Blocks"]);
  if (sharedHit === null && sharedRead === null && tempRead === null && tempWritten === null) {
    return null;
  }
  return {
    sharedHit: sharedHit ?? 0,
    sharedRead: sharedRead ?? 0,
    tempRead: tempRead ?? 0,
    tempWritten: tempWritten ?? 0,
  };
}

function detailsOf(raw: Record<string, unknown>): string[] {
  const details: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (STRUCTURAL_KEYS.has(key) || value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      if (value.length > 0) details.push(`${key}: ${value.map(String).join(", ")}`);
    } else if (typeof value === "object") {
      details.push(`${key}: ${JSON.stringify(value)}`);
    } else {
      details.push(`${key}: ${String(value)}`);
    }
  }
  return details;
}

/** Accepts the EXPLAIN result array, the bare entry, or the Plan object itself. */
function extractEntry(input: unknown): { entry: Record<string, unknown>; plan: Record<string, unknown> } | null {
  const candidate = Array.isArray(input) ? input[0] : input;
  if (!isRecord(candidate)) return null;
  if (isRecord(candidate.Plan)) return { entry: candidate, plan: candidate.Plan };
  if (text(candidate["Node Type"])) return { entry: {}, plan: candidate };
  return null;
}

export function parseQueryPlan(input: unknown): QueryPlan {
  const extracted = extractEntry(input);
  const nodes: PlanNode[] = [];

  if (extracted) {
    const visit = (raw: Record<string, unknown>, depth: number): PlanNode => {
      const nodeType = text(raw["Node Type"]) ?? "Unknown";
      const relation = text(raw["Relation Name"]);
      const id = nodes.length;
      const node: PlanNode = {
        id,
        depth,
        label: relation ? `${nodeType} on ${relation}` : nodeType,
        nodeType,
        relation,
        actualMs: num(raw["Actual Total Time"]),
        exclusiveMs: null,
        actualRows: num(raw["Actual Rows"]),
        plannedRows: num(raw["Plan Rows"]),
        loops: num(raw["Actual Loops"]) ?? 1,
        percent: null,
        buffers: buffersOf(raw),
        details: detailsOf(raw),
        raw,
      };
      nodes.push(node);
      const children = Array.isArray(raw.Plans) ? raw.Plans.filter(isRecord) : [];
      let childTotal = 0;
      for (const child of children) {
        childTotal += visit(child, depth + 1).actualMs ?? 0;
      }
      if (node.actualMs !== null) {
        node.exclusiveMs = Math.max(0, node.actualMs - childTotal);
      }
      return node;
    };
    visit(extracted.plan, 0);
  }

  const root = nodes[0] ?? null;
  const entry = extracted?.entry ?? {};
  const planningTimeMs = num(entry["Planning Time"]);
  // Execution Time at the top level; fall back to the root's inclusive time.
  const executionTimeMs = num(entry["Execution Time"]) ?? root?.actualMs ?? null;

  if (executionTimeMs !== null && executionTimeMs > 0) {
    for (const node of nodes) {
      node.percent = node.exclusiveMs !== null
        ? Math.min(100, (node.exclusiveMs / executionTimeMs) * 100)
        : null;
    }
  }

  let hotspotId: number | null = null;
  let best = 0;
  for (const node of nodes) {
    if (node.percent !== null && node.percent > best) {
      best = node.percent;
      hotspotId = node.id;
    }
  }

  return {
    nodes,
    root,
    planningTimeMs,
    executionTimeMs,
    totalBuffers: root?.buffers ?? null,
    nodeCount: nodes.length,
    hotspotId,
    raw: input,
  };
}

/** "1,420" — buffer counts in plan output. */
export function formatBlockCount(n: number): string {
  return n.toLocaleString("en-US");
}

/** "18.18 ms" or "—" when ANALYZE data is missing. */
export function formatPlanMs(ms: number | null): string {
  return ms === null ? "—" : `${ms.toFixed(2)} ms`;
}

/** "hit=1,420 read=12" — compact buffer summary for a table cell. */
export function formatBuffers(buffers: PlanNodeBuffers | null): string {
  if (!buffers) return "—";
  const parts: string[] = [];
  if (buffers.sharedHit) parts.push(`hit=${formatBlockCount(buffers.sharedHit)}`);
  if (buffers.sharedRead) parts.push(`read=${formatBlockCount(buffers.sharedRead)}`);
  if (buffers.tempRead) parts.push(`temp r=${formatBlockCount(buffers.tempRead)}`);
  if (buffers.tempWritten) parts.push(`temp w=${formatBlockCount(buffers.tempWritten)}`);
  return parts.length > 0 ? parts.join(" ") : "hit=0";
}
