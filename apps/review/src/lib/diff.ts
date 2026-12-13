export type DiffMode = "split" | "unified";
export type DiffCellKind = "context" | "added" | "deleted";

export interface DiffCell {
  line: number;
  text: string;
  kind: DiffCellKind;
}

export interface DiffRow {
  id: string;
  kind: "context" | "change" | "hunk";
  left?: DiffCell;
  right?: DiffCell;
  header?: string;
}

interface Block {
  deletions: DiffCell[];
  additions: DiffCell[];
}

const unchanged = (left?: DiffCell, right?: DiffCell) =>
  left && right && left.text.replace(/\s+/g, "") === right.text.replace(/\s+/g, "");

/** Parse a Git unified patch into paired rows. No HTML or regex code rewriting. */
export function parseDiff(patch: string, mode: DiffMode = "split", hideWhitespace = false): DiffRow[] {
  const logical: DiffRow[] = [];
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;
  let block: Block = { deletions: [], additions: [] };

  const flush = () => {
    const count = Math.max(block.deletions.length, block.additions.length);
    for (let index = 0; index < count; index++) {
      const left = block.deletions[index];
      const right = block.additions[index];
      if (hideWhitespace && unchanged(left, right)) continue;
      logical.push({ id: `change-${logical.length}`, kind: "change", left, right });
    }
    block = { deletions: [], additions: [] };
  };

  for (const source of patch.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(source);
    if (hunk) {
      flush();
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      inHunk = true;
      logical.push({ id: `hunk-${logical.length}`, kind: "hunk", header: source });
      continue;
    }
    if (!inHunk || source.startsWith("\\ No newline")) continue;
    if (source.startsWith("-")) {
      block.deletions.push({ line: oldLine++, text: source.slice(1), kind: "deleted" });
    } else if (source.startsWith("+")) {
      block.additions.push({ line: newLine++, text: source.slice(1), kind: "added" });
    } else {
      flush();
      const text = source.startsWith(" ") ? source.slice(1) : source;
      logical.push({
        id: `context-${logical.length}`,
        kind: "context",
        left: { line: oldLine++, text, kind: "context" },
        right: { line: newLine++, text, kind: "context" },
      });
    }
  }
  flush();

  if (mode === "split") return logical;
  return logical.flatMap((row) => {
    if (row.kind !== "change") return [row];
    const rows: DiffRow[] = [];
    if (row.left) rows.push({ ...row, id: `${row.id}-left`, right: undefined });
    if (row.right) rows.push({ ...row, id: `${row.id}-right`, left: undefined });
    return rows;
  });
}

export function languageForPath(path: string): string {
  const extension = path.split(".").pop()?.toLowerCase() ?? "text";
  const aliases: Record<string, string> = {
    ts: "typescript", tsx: "tsx", js: "javascript", jsx: "jsx", rs: "rust",
    py: "python", rb: "ruby", sh: "bash", yml: "yaml", md: "markdown",
    "c++": "cpp", cc: "cpp", h: "c", cs: "csharp",
  };
  return aliases[extension] ?? extension;
}
