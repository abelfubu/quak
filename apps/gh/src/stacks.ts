export interface StackPr {
  id: string;
  repo: string;
  number: number;
  headRef: string;
  baseRef: string;
  updatedAt: string;
}

export interface PrStack<T extends StackPr = StackPr> {
  id: string;
  repo: string;
  members: T[];
}

/** Port of the old gh-inbox head/base stack grouping. */
export function buildPrStacks<T extends StackPr>(prs: T[]): PrStack<T>[] {
  const seen = new Set<string>();
  const unique = prs.filter((pr) => {
    if (seen.has(pr.id)) return false;
    seen.add(pr.id);
    return true;
  });
  const byHead = new Map<string, T>();
  for (const pr of unique) if (!byHead.has(`${pr.repo}:${pr.headRef}`)) byHead.set(`${pr.repo}:${pr.headRef}`, pr);
  const parents = new Map<string, T>();
  for (const pr of unique) {
    const below = byHead.get(`${pr.repo}:${pr.baseRef}`);
    if (below && below.id !== pr.id) parents.set(pr.id, below);
  }
  const children = new Map<string, T[]>();
  for (const pr of unique) {
    const parent = parents.get(pr.id);
    if (parent) children.set(parent.id, [...(children.get(parent.id) ?? []), pr]);
  }
  const groups: PrStack<T>[] = [];
  for (const root of unique.filter((pr) => !parents.has(pr.id))) {
    const members: T[] = [];
    const walk = (pr: T) => {
      members.push(pr);
      for (const child of (children.get(pr.id) ?? []).slice().sort((a, b) => a.number - b.number)) walk(child);
    };
    walk(root);
    groups.push({ id: root.id, repo: root.repo, members });
  }
  return groups.sort((a, b) => {
    const updatedA = Math.max(...a.members.map((pr) => Date.parse(pr.updatedAt)));
    const updatedB = Math.max(...b.members.map((pr) => Date.parse(pr.updatedAt)));
    return updatedB - updatedA;
  });
}
