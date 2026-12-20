import type { WorkspaceEntry, WorkspaceFileSystem, WorkspaceNode } from "@quak/workspace";
import { FileTypeIcon } from "@quak/workspace";
import { isTauri } from "@tauri-apps/api/core";

export function nativePath(root: string, relative = "") {
  return relative ? `${root.replace(/[\\/]$/, "")}/${relative}` : root;
}

export function createTauriFileSystem(): WorkspaceFileSystem {
  return {
    async list(directory) {
      const { readDir } = await import("@tauri-apps/plugin-fs");
      return (await readDir(directory)).map((entry): WorkspaceEntry => ({ name: entry.name, path: `${directory}/${entry.name}`, kind: entry.isDirectory ? "directory" : "file" }));
    },
    async readFile(path) { const { readTextFile } = await import("@tauri-apps/plugin-fs"); return readTextFile(path); },
    async writeFile(path, contents) { const { writeTextFile } = await import("@tauri-apps/plugin-fs"); await writeTextFile(path, contents); },
    async createDirectory(path) { const { mkdir } = await import("@tauri-apps/plugin-fs"); await mkdir(path, { recursive: true }); },
    async rename(from, to) { const { rename } = await import("@tauri-apps/plugin-fs"); await rename(from, to); },
    async remove(path) { const { remove } = await import("@tauri-apps/plugin-fs"); await remove(path, { recursive: true }); },
  };
}

export function memoryFileSystem(files: Record<string, string>): WorkspaceFileSystem {
  return {
    async list(directory) {
      const children: Record<string, WorkspaceEntry[]> = {
        "/demo": [
          { name: "requests", path: "/demo/requests", kind: "directory" },
          { name: "environments", path: "/demo/environments", kind: "directory" },
          { name: "README.md", path: "/demo/README.md", kind: "file" },
        ],
        "/demo/requests": [
          { name: "auth", path: "/demo/requests/auth", kind: "directory" },
          { name: "users", path: "/demo/requests/users", kind: "directory" },
        ],
        "/demo/requests/auth": [{ name: "login.http", path: "/demo/requests/auth/login.http", kind: "file" }],
        "/demo/requests/users": [{ name: "list.http", path: "/demo/requests/users/list.http", kind: "file" }],
        "/demo/environments": [{ name: "local.json", path: "/demo/environments/local.json", kind: "file" }],
      };
      for (const path of Object.keys(files)) {
        const separator = path.lastIndexOf("/");
        if (separator < 0 || path.slice(0, separator) !== directory) continue;
        const name = path.slice(separator + 1);
        const entries = children[directory] ?? (children[directory] = []);
        if (!entries.some((entry) => entry.path === path)) entries.push({ name, path, kind: "file" });
      }
      return children[directory] ?? [];
    },
    async readFile(path) { if (!(path in files)) throw new Error(`File not found: ${path}`); return files[path]; },
    async writeFile(path, contents) { files[path] = contents; },
    async createDirectory() {},
    async rename(from, to) { files[to] = files[from]; delete files[from]; },
    async remove(path) { delete files[path]; },
  };
}

export function toWorkspaceNodes(entries: WorkspaceEntry[], root: string): WorkspaceNode[] {
  return entries.sort((a, b) => a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "directory" ? -1 : 1).map((entry) => ({
    id: `${entry.kind}:${entry.path}`,
    name: entry.name,
    path: entry.path.startsWith(`${root}/`) ? entry.path.slice(root.length + 1) : entry.path,
    kind: entry.kind,
    iconNode: entry.kind === "file" ? <FileTypeIcon path={entry.name} /> : undefined,
  }));
}

export async function loadDirectory(fs: WorkspaceFileSystem, root: string, relative = ""): Promise<WorkspaceNode[]> {
  const entries = await fs.list(nativePath(root, relative));
  const nodes = toWorkspaceNodes(entries, root);
  for (const node of nodes) {
    if (node.kind === "directory") node.children = await loadDirectory(fs, root, node.path);
  }
  return nodes;
}

export const browserFileSystem = () => memoryFileSystem({
  "/demo/requests/auth/login.http": "POST https://api.example.com/v1/auth/login\nContent-Type: application/json\n\n{\n  \"email\": \"ada@example.com\",\n  \"password\": \"{{password}}\"\n}\n",
  "/demo/requests/users/list.http": "GET https://api.example.com/v1/users\nAccept: application/json\n",
  "/demo/requests/multi.http": "GET https://api.example.com/v1/health\n\n### Delete user\nDELETE https://api.example.com/v1/users/1\n",
  "/demo/environments/local.json": '{"host":"https://api.example.com","password":"secret"}\n',
  "/demo/environments/production.json": '{"host":"https://api.example.com","password":"production-secret"}\n',
  "/demo/README.md": "# Quak HTTP demo\n",
});

export const isNative = () => isTauri();
