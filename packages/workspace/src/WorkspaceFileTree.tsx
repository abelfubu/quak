import { createEffect, createMemo, createSignal, on } from "solid-js";
import { cx, Tree, type TreeNode } from "@quak/ui";
import {
  filterWorkspaceTree,
  flattenWorkspaceFiles,
  flattenWorkspaceTree,
  workspaceDirectoryIds,
  type WorkspaceNode,
} from "./tree";
import "./WorkspaceFileTree.css";

export interface WorkspaceFileTreeProps {
  nodes: WorkspaceNode[];
  filter?: string;
  flat?: boolean;
  selectedId?: string | null;
  expandedIds?: ReadonlySet<string>;
  /** Change this when a different project is opened. */
  resetKey?: string;
  class?: string;
  onExpandedChange?: (ids: ReadonlySet<string>) => void;
  onSelect?: (node: WorkspaceNode) => void;
  onActivate?: (node: WorkspaceNode) => void;
  ref?: (element: HTMLDivElement) => void;
}

/** Shared project/file sidebar behavior. Domain-specific rows are supplied by WorkspaceNode. */
export function WorkspaceFileTree(props: WorkspaceFileTreeProps) {
  const [internalExpanded, setInternalExpanded] = createSignal<ReadonlySet<string> | null>(null);
  const [internalSelected, setInternalSelected] = createSignal<string | null>(null);
  const filtered = createMemo(() => filterWorkspaceTree(props.nodes, props.filter ?? ""));
  const expanded = () => props.expandedIds ?? internalExpanded() ?? new Set(workspaceDirectoryIds(props.nodes));
  const selected = () => props.selectedId === undefined ? internalSelected() : props.selectedId;

  createEffect(on(() => props.resetKey, () => {
    setInternalExpanded(null);
    setInternalSelected(null);
  }));

  const nodes = createMemo<TreeNode[]>(() => {
    const mapNode = (node: WorkspaceNode, depth: number, flat = false): TreeNode => ({
      id: node.id,
      label: node.name,
      detail: flat && node.path.includes("/") ? node.path.slice(0, node.path.lastIndexOf("/")) : undefined,
      depth,
      expanded: node.kind === "directory" && expanded().has(node.id),
      hasChildren: node.kind === "directory",
      icon: node.icon ?? (node.kind === "directory" ? "folder" : "file"),
      iconNode: node.iconNode,
      meta: node.meta,
      metaClass: node.metaClass,
      class: cx(node.class, flat && "workspace-file-flat"),
      title: node.title ?? node.path,
    });
    if (props.flat) return flattenWorkspaceFiles(filtered()).sort((a, b) => a.path.localeCompare(b.path)).map((node) => mapNode(node, 0, true));
    return flattenWorkspaceTree(filtered(), expanded()).map(({ node, depth }) => mapNode(node, depth));
  });

  function toggle(node: TreeNode) {
    const next = new Set(expanded());
    if (next.has(node.id)) next.delete(node.id);
    else next.add(node.id);
    if (props.expandedIds === undefined) setInternalExpanded(next);
    props.onExpandedChange?.(next);
  }

  function select(node: TreeNode) {
    setInternalSelected(node.id);
    const domain = findNode(props.nodes, node.id);
    if (domain) props.onSelect?.(domain);
  }

  function activate(node: TreeNode) {
    const domain = findNode(props.nodes, node.id);
    if (!domain) return;
    if (domain.kind === "directory") toggle(node);
    else props.onActivate?.(domain);
  }

  return <Tree
    class={cx("workspace-file-tree", props.class)}
    nodes={nodes()}
    selectedId={selected()}
    onSelect={select}
    onToggle={toggle}
    onActivate={activate}
    ref={props.ref}
  />;
}

function findNode(nodes: WorkspaceNode[], id: string): WorkspaceNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const match = findNode(node.children ?? [], id);
    if (match) return match;
  }
  return undefined;
}
