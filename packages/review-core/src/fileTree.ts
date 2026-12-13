import type { ReviewFile, ReviewFileStatus } from "./types";

export interface ReviewDirectoryStats {
  fileCount: number;
  additions: number;
  deletions: number;
  comments: number;
  byStatus: Record<ReviewFileStatus, number>;
}

export interface ReviewFileNode {
  kind: "file";
  id: string;
  name: string;
  path: string;
  file: ReviewFile;
}

export interface ReviewDirectoryNode {
  kind: "directory";
  id: string;
  name: string;
  path: string;
  children: ReviewTreeNode[];
  stats: ReviewDirectoryStats;
}

export type ReviewTreeNode = ReviewFileNode | ReviewDirectoryNode;

export interface ReviewTreeEntry {
  node: ReviewTreeNode;
  depth: number;
}

interface MutableDirectory {
  name: string;
  path: string;
  directories: Map<string, MutableDirectory>;
  files: ReviewFileNode[];
}

const EMPTY_STATS = (): ReviewDirectoryStats => ({
  fileCount: 0,
  additions: 0,
  deletions: 0,
  comments: 0,
  byStatus: {
    added: 0,
    modified: 0,
    deleted: 0,
    renamed: 0,
    copied: 0,
    "type-changed": 0,
  },
});

/** Reject unsafe agent handoff paths before they reach a cache or filesystem. */
export function normalizeReviewPath(path: string): string {
  const normalized = path.replace(/^\.\//, "");
  if (
    !normalized ||
    normalized.startsWith("/") ||
    normalized.includes("\0") ||
    normalized.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    throw new Error(`Invalid review path: ${JSON.stringify(path)}`);
  }
  return normalized;
}

export function buildReviewFileTree(files: ReviewFile[]): ReviewTreeNode[] {
  const root: MutableDirectory = { name: "", path: "", directories: new Map(), files: [] };

  for (const input of files) {
    const path = normalizeReviewPath(input.path);
    if (input.oldPath !== undefined) normalizeReviewPath(input.oldPath);
    const parts = path.split("/");
    const fileName = parts.pop()!;
    let parent = root;

    for (const name of parts) {
      const directoryPath = parent.path ? `${parent.path}/${name}` : name;
      if (parent.files.some((file) => file.path === directoryPath)) {
        throw new Error(`Review path is both a file and directory: ${directoryPath}`);
      }
      let directory = parent.directories.get(name);
      if (!directory) {
        directory = { name, path: directoryPath, directories: new Map(), files: [] };
        parent.directories.set(name, directory);
      }
      parent = directory;
    }

    if (parent.directories.has(fileName) || parent.files.some((file) => file.path === path)) {
      throw new Error(`Duplicate or conflicting review path: ${path}`);
    }
    const file = { ...input, path };
    parent.files.push({ kind: "file", id: `file:${path}`, name: fileName, path, file });
  }

  return finishDirectory(root).children;
}

function finishDirectory(directory: MutableDirectory): ReviewDirectoryNode {
  const directories = [...directory.directories.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(finishDirectory);
  const files = [...directory.files].sort((a, b) => a.name.localeCompare(b.name));
  const stats = EMPTY_STATS();

  for (const file of files) {
    stats.fileCount++;
    stats.additions += file.file.additions;
    stats.deletions += file.file.deletions;
    stats.comments += file.file.commentCount ?? 0;
    stats.byStatus[file.file.status]++;
  }
  for (const child of directories) {
    stats.fileCount += child.stats.fileCount;
    stats.additions += child.stats.additions;
    stats.deletions += child.stats.deletions;
    stats.comments += child.stats.comments;
    for (const status of Object.keys(stats.byStatus) as ReviewFileStatus[]) {
      stats.byStatus[status] += child.stats.byStatus[status];
    }
  }

  return {
    kind: "directory",
    id: `directory:${directory.path}`,
    name: directory.name,
    path: directory.path,
    children: [...directories, ...files],
    stats,
  };
}

/** Keep matching files and all their ancestors. A matching directory keeps its subtree. */
export function filterReviewFileTree(nodes: ReviewTreeNode[], query: string): ReviewTreeNode[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return nodes;

  return nodes.flatMap((node): ReviewTreeNode[] => {
    if (node.kind === "file") {
      return node.path.toLocaleLowerCase().includes(needle) ||
        node.file.oldPath?.toLocaleLowerCase().includes(needle)
        ? [node]
        : [];
    }
    if (node.path.toLocaleLowerCase().includes(needle)) return [node];
    const children = filterReviewFileTree(node.children, query);
    return children.length ? [{ ...node, children }] : [];
  });
}

export function flattenReviewFileTree(
  nodes: ReviewTreeNode[],
  expanded: ReadonlySet<string>,
  depth = 0,
): ReviewTreeEntry[] {
  return nodes.flatMap((node): ReviewTreeEntry[] => {
    const entry = [{ node, depth }];
    if (node.kind !== "directory" || !expanded.has(node.id)) return entry;
    return [...entry, ...flattenReviewFileTree(node.children, expanded, depth + 1)];
  });
}

export function reviewDirectoryIds(nodes: ReviewTreeNode[]): string[] {
  return nodes.flatMap((node) =>
    node.kind === "directory" ? [node.id, ...reviewDirectoryIds(node.children)] : [],
  );
}
