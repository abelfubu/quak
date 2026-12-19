/** Filesystem boundary for native projects and browser/test implementations. */
export interface WorkspaceEntry {
  name: string;
  path: string;
  kind: "file" | "directory";
}

export interface WorkspaceFileSystem {
  list(directory: string): Promise<WorkspaceEntry[]>;
  readFile(path: string): Promise<string>;
  writeFile(path: string, contents: string): Promise<void>;
  createDirectory(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
}
