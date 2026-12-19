import type { JSX } from "solid-js";
import type { IconName } from "@quak/ui";

/** Application-neutral tree item. Domain metadata belongs in the adapter. */
export interface WorkspaceNode {
  id: string;
  name: string;
  path: string;
  kind: "file" | "directory";
  children?: WorkspaceNode[];
  icon?: IconName;
  iconNode?: JSX.Element;
  meta?: string;
  metaClass?: string;
  class?: string;
  title?: string;
  /** Optional alternate text used by project search, such as a renamed path. */
  searchText?: string;
}

export interface WorkspaceTreeEntry {
  node: WorkspaceNode;
  depth: number;
}

/** Keep matching files and ancestors. A matching directory keeps its subtree. */
export function filterWorkspaceTree(nodes: WorkspaceNode[], query: string): WorkspaceNode[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return nodes;
  return nodes.flatMap((node): WorkspaceNode[] => {
    if (node.kind === "file") return node.path.toLocaleLowerCase().includes(needle) || node.searchText?.toLocaleLowerCase().includes(needle) ? [node] : [];
    if (node.path.toLocaleLowerCase().includes(needle)) return [node];
    const children = filterWorkspaceTree(node.children ?? [], query);
    return children.length ? [{ ...node, children }] : [];
  });
}

export function flattenWorkspaceTree(
  nodes: WorkspaceNode[],
  expanded: ReadonlySet<string>,
  depth = 0,
): WorkspaceTreeEntry[] {
  return nodes.flatMap((node): WorkspaceTreeEntry[] => {
    const entry = [{ node, depth }];
    if (node.kind !== "directory" || !expanded.has(node.id)) return entry;
    return [...entry, ...flattenWorkspaceTree(node.children ?? [], expanded, depth + 1)];
  });
}

export function workspaceDirectoryIds(nodes: WorkspaceNode[]): string[] {
  return nodes.flatMap((node) => node.kind === "directory"
    ? [node.id, ...workspaceDirectoryIds(node.children ?? [])]
    : []);
}

export function flattenWorkspaceFiles(nodes: WorkspaceNode[]): WorkspaceNode[] {
  return nodes.flatMap((node) => node.kind === "file" ? [node] : flattenWorkspaceFiles(node.children ?? []));
}
