import { createEffect, createMemo, createSignal, on } from "solid-js";
import {
  buildReviewFileTree,
  filterReviewFileTree,
  flattenReviewFileTree,
  reviewDirectoryIds,
  type ReviewFile,
  type ReviewTreeNode,
} from "@quak/review-core";
import { Tree, type TreeNode } from "@quak/ui";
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
  selectedPath?: string | null;
  expandedIds?: ReadonlySet<string>;
  onExpandedChange?: (ids: ReadonlySet<string>) => void;
  onSelectFile?: (file: ReviewFile) => void;
  onActivateFile?: (file: ReviewFile) => void;
  onSelectNode?: (node: ReviewTreeNode) => void;
  ref?: (element: HTMLDivElement) => void;
}

/** Real nested file tree. The parent may persist expandedIds per review tab. */
export function ReviewFileTree(props: ReviewFileTreeProps) {
  const [internalExpanded, setInternalExpanded] = createSignal<ReadonlySet<string> | null>(null);
  const [selected, setSelected] = createSignal<string | null>(null);
  const tree = createMemo(() => buildReviewFileTree(props.files));
  const filtered = createMemo(() => filterReviewFileTree(tree(), props.filter ?? ""));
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

  const nodes = createMemo<TreeNode[]>(() =>
    flattenReviewFileTree(filtered(), expanded()).map(({ node, depth }) => ({
      id: node.id,
      label: node.name,
      depth,
      expanded: node.kind === "directory" && expanded().has(node.id),
      hasChildren: node.kind === "directory",
      icon: node.kind === "directory" ? "folder" : "file",
      meta: node.kind === "directory"
        ? `${node.stats.fileCount} ${node.stats.fileCount === 1 ? "file" : "files"}`
        : `${STATUS_LABEL[node.file.status]}  +${node.file.additions} −${node.file.deletions}`,
      class: node.kind === "file" ? `review-tree-file review-tree-${node.file.status}` : "review-tree-directory",
      metaClass: node.kind === "file" ? `review-tree-${node.file.status}` : undefined,
      title: node.kind === "file" && node.file.oldPath
        ? `${node.file.oldPath} → ${node.path}`
        : node.path,
    })),
  );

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
