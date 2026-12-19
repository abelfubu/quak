import { createEffect, createMemo, createSignal, on } from "solid-js";
import {
  buildReviewFileTree,
  filterReviewFileTree,
  flattenReviewFileTree,
  reviewDirectoryIds,
  type ReviewDirectoryNode,
  type ReviewFile,
  type ReviewFileNode,
  type ReviewTreeNode,
} from "@quak/review-core";
import { Icon, Tree, type TreeNode } from "@quak/ui";
import { FileTypeIcon } from "./FileTypeIcon";
import "./ReviewFileTree.css";

const STATUS_LABEL = {
  added: "A",
  modified: "M",
  deleted: "D",
  renamed: "R",
  copied: "C",
  "type-changed": "T",
} as const;

export interface ReviewFileTreeProps {
  reviewId: string;
  files: ReviewFile[];
  filter?: string;
  /** Show every file at depth zero with its full path. */
  flat?: boolean;
  viewedPaths?: ReadonlySet<string>;
  selectedPath?: string | null;
  expandedIds?: ReadonlySet<string>;
  onExpandedChange?: (ids: ReadonlySet<string>) => void;
  onSelectFile?: (file: ReviewFile) => void;
  onActivateFile?: (file: ReviewFile) => void;
  onSelectNode?: (node: ReviewTreeNode) => void;
  ref?: (element: HTMLDivElement) => void;
}

/** Merge directory-only chains without hiding real branches. */
function compactDirectory(node: ReviewDirectoryNode): ReviewDirectoryNode {
  let current = node;
  let name = node.name;
  while (current.children.length === 1 && current.children[0].kind === "directory") {
    current = current.children[0];
    name += `/${current.name}`;
  }
  return {
    ...current,
    name,
    children: current.children.map((child) => child.kind === "directory" ? compactDirectory(child) : child),
  };
}

/** Real nested file tree. The parent may persist expandedIds per review tab. */
export function ReviewFileTree(props: ReviewFileTreeProps) {
  const [internalExpanded, setInternalExpanded] = createSignal<ReadonlySet<string> | null>(null);
  const [selected, setSelected] = createSignal<string | null>(null);
  const tree = createMemo(() => buildReviewFileTree(props.files));
  const compactTree = createMemo(() => tree().map((node) => node.kind === "directory" ? compactDirectory(node) : node));
  const filtered = createMemo(() => filterReviewFileTree(compactTree(), props.filter ?? ""));
  const expanded = () => props.expandedIds ?? internalExpanded() ?? new Set(reviewDirectoryIds(tree()));

  createEffect(on(
    () => props.reviewId,
    () => {
      setInternalExpanded(null);
      setSelected(props.selectedPath ? `file:${props.selectedPath}` : null);
    },
  ));
  createEffect(() => {
    if (props.selectedPath !== undefined) {
      setSelected(props.selectedPath ? `file:${props.selectedPath}` : null);
    }
  });

  const nodes = createMemo<TreeNode[]>(() => {
    const mapNode = (node: ReviewTreeNode, depth: number, flat = false): TreeNode => ({
      id: node.id,
      label: node.name,
      detail: flat && node.path.includes("/") ? node.path.slice(0, node.path.lastIndexOf("/")) : undefined,
      depth,
      expanded: node.kind === "directory" && expanded().has(node.id),
      hasChildren: node.kind === "directory",
      icon: node.kind === "directory" ? "folder" : props.viewedPaths?.has(node.path) ? "checkCircle" : "file",
      iconNode: node.kind === "file" ? props.viewedPaths?.has(node.path)
        ? <span class="review-tree-reviewed review-file-type-icon" role="img" aria-label="Reviewed"><Icon name="checkCircle" size={14} /></span>
        : <FileTypeIcon path={node.path} /> : undefined,
      meta: node.kind === "directory"
        ? `${node.stats.fileCount} ${node.stats.fileCount === 1 ? "file" : "files"}`
        : `${STATUS_LABEL[node.file.status]}  +${node.file.additions} −${node.file.deletions}`,
      class: node.kind === "file" ? `review-tree-file review-tree-${node.file.status} ${props.viewedPaths?.has(node.path) ? "review-tree-viewed" : ""} ${flat ? "review-tree-file-flat" : ""}` : "review-tree-directory",
      metaClass: node.kind === "file" ? `review-tree-${node.file.status}` : undefined,
      title: node.kind === "file" && node.file.oldPath
        ? `${node.file.oldPath} → ${node.path}${props.viewedPaths?.has(node.path) ? " · Viewed" : ""}`
        : `${node.path}${node.kind === "file" && props.viewedPaths?.has(node.path) ? " · Viewed" : ""}`,
    });
    if (props.flat) {
      const files: ReviewFileNode[] = [];
      const collect = (entries: ReviewTreeNode[]) => entries.forEach((node) => {
        if (node.kind === "file") files.push(node);
        else collect(node.children);
      });
      collect(filtered());
      return files.sort((a, b) => a.path.localeCompare(b.path)).map((node) => mapNode(node, 0, true));
    }
    return flattenReviewFileTree(filtered(), expanded()).map(({ node, depth }) => mapNode(node, depth));
  });

  function toggle(node: TreeNode) {
    const next = new Set(expanded());
    if (next.has(node.id)) next.delete(node.id);
    else next.add(node.id);
    if (props.expandedIds === undefined) setInternalExpanded(next);
    props.onExpandedChange?.(next);
  }

  function domainNode(id: string): ReviewTreeNode | undefined {
    const visit = (nodes: ReviewTreeNode[]): ReviewTreeNode | undefined => {
      for (const node of nodes) {
        if (node.id === id) return node;
        if (node.kind === "directory") {
          const match = visit(node.children);
          if (match) return match;
        }
      }
      return undefined;
    };
    return visit(tree());
  }

  function select(node: TreeNode) {
    setSelected(node.id);
    const domain = domainNode(node.id);
    if (!domain) return;
    props.onSelectNode?.(domain);
    if (domain.kind === "file") props.onSelectFile?.(domain.file);
  }

  function activate(node: TreeNode) {
    const domain = domainNode(node.id);
    if (!domain) return;
    if (domain.kind === "directory") toggle(node);
    else props.onActivateFile?.(domain.file);
  }

  return (
    <Tree
      class="review-file-tree"
      nodes={nodes()}
      selectedId={selected()}
      onSelect={select}
      onToggle={toggle}
      onActivate={activate}
      ref={props.ref}
    />
  );
}
