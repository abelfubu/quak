import type { JSX } from "solid-js";

export type FileType = "typescript" | "javascript" | "json" | "rust" | "go" | "python" | "markdown" | "css" | "html" | "yaml" | "toml" | "shell" | "sql" | "image" | "lock" | "file";

const EXTENSIONS: Record<string, FileType> = {
  ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  json: "json", jsonc: "json", json5: "json",
  rs: "rust", go: "go", py: "python", pyw: "python",
  md: "markdown", mdx: "markdown", markdown: "markdown",
  css: "css", scss: "css", sass: "css", less: "css",
  html: "html", htm: "html", vue: "html", svelte: "html",
  yml: "yaml", yaml: "yaml", toml: "toml",
  sh: "shell", bash: "shell", zsh: "shell", fish: "shell",
  sql: "sql", png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "image", ico: "image",
  lock: "lock",
};

const FILENAMES: Record<string, FileType> = {
  "cargo.toml": "rust", "cargo.lock": "lock", dockerfile: "shell",
  "package.json": "json", "pnpm-lock.yaml": "lock", "package-lock.json": "lock",
  ".gitignore": "file", ".gitattributes": "file",
};

const LABELS: Record<Exclude<FileType, "file" | "image" | "lock">, string> = {
  typescript: "TS", javascript: "JS", json: "{}", rust: "RS", go: "GO", python: "PY",
  markdown: "M↓", css: "#", html: "<>", yaml: "Y", toml: "T", shell: "$", sql: "DB",
};

/** Pure lookup: no imports, requests, or per-file icon modules. */
export function fileTypeFor(path: string): FileType {
  const filename = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  const exact = FILENAMES[filename];
  if (exact) return exact;
  if (filename.endsWith(".d.ts")) return "typescript";
  const extension = filename.includes(".") ? filename.slice(filename.lastIndexOf(".") + 1) : "";
  return EXTENSIONS[extension] ?? "file";
}

export function FileTypeIcon(props: { path: string }): JSX.Element {
  const type = () => fileTypeFor(props.path);
  const label = () => type() in LABELS ? LABELS[type() as keyof typeof LABELS] : "";
  return (
    <svg class={`review-file-type-icon review-file-type-${type()}`} data-file-type={type()} data-file-path={props.path} width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M9 1.5H3.75A1.25 1.25 0 0 0 2.5 2.75v10.5a1.25 1.25 0 0 0 1.25 1.25h8.5a1.25 1.25 0 0 0 1.25-1.25V6L9 1.5Z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" />
      <path d="M9 1.5V6h4.5" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" />
      {type() === "image" ? <><circle cx="5.5" cy="8" r=".8" fill="currentColor" /><path d="m4 12 2.5-2.5 1.7 1.5 1.5-1.5L12 12" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" /></> : type() === "lock" ? <><rect x="5" y="8" width="6" height="4" rx=".7" stroke="currentColor" stroke-width="1" /><path d="M6.5 8V6.5a1.5 1.5 0 0 1 3 0V8" stroke="currentColor" stroke-width="1" /></> : label() ? <text x="8" y="11.3" text-anchor="middle" fill="currentColor" font-family="var(--font-mono, monospace)" font-size={label().length > 2 ? "4.1" : "5"} font-weight="700">{label()}</text> : null}
    </svg>
  );
}
