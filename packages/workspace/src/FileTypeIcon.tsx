import type { JSX } from "solid-js";

export type FileType = "typescript" | "typescript-def" | "react" | "javascript" | "json" | "rust" | "go" | "python" | "markdown" | "readme" | "css" | "html" | "yaml" | "toml" | "shell" | "sql" | "http" | "image" | "lock" | "vue" | "svelte" | "docker" | "git" | "npm" | "pnpm" | "xml" | "c" | "cpp" | "java" | "ruby" | "php" | "swift" | "kotlin" | "pdf" | "file";

const EXTENSIONS: Record<string, FileType> = {
  ts: "typescript", mts: "typescript", cts: "typescript",
  js: "javascript", mjs: "javascript", cjs: "javascript",
  json: "json", jsonc: "json", json5: "json",
  rs: "rust", go: "go", py: "python", pyw: "python",
  md: "markdown", mdx: "markdown", markdown: "markdown",
  css: "css", scss: "css", sass: "css", less: "css",
  html: "html", htm: "html",
  yml: "yaml", yaml: "yaml", toml: "toml",
  sh: "shell", bash: "shell", zsh: "shell", fish: "shell",
  sql: "sql", http: "http", rest: "http", png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "image", ico: "image",
  lock: "lock", xml: "xml", c: "c", h: "c", cpp: "cpp", cc: "cpp", cxx: "cpp", hpp: "cpp",
  java: "java", rb: "ruby", php: "php", swift: "swift", kt: "kotlin", kts: "kotlin", pdf: "pdf",
};

const FILENAMES: Record<string, FileType> = {
  "cargo.toml": "rust", "cargo.lock": "lock", dockerfile: "docker",
  "package.json": "npm", "pnpm-lock.yaml": "pnpm", "package-lock.json": "lock",
  ".gitignore": "git", ".gitattributes": "git", "readme.md": "readme",
};

/** The icon URL is resolved at build time. No runtime icon requests or icon package. */
const ICON_URLS: Record<FileType, string> = {
  typescript: new URL("./icons/typescript.svg", import.meta.url).href,
  "typescript-def": new URL("./icons/typescript-def.svg", import.meta.url).href,
  react: new URL("./icons/react_ts.svg", import.meta.url).href,
  javascript: new URL("./icons/javascript.svg", import.meta.url).href,
  json: new URL("./icons/json.svg", import.meta.url).href,
  rust: new URL("./icons/rust.svg", import.meta.url).href,
  go: new URL("./icons/go.svg", import.meta.url).href,
  python: new URL("./icons/python.svg", import.meta.url).href,
  markdown: new URL("./icons/markdown.svg", import.meta.url).href,
  readme: new URL("./icons/readme.svg", import.meta.url).href,
  css: new URL("./icons/css.svg", import.meta.url).href,
  html: new URL("./icons/html.svg", import.meta.url).href,
  yaml: new URL("./icons/yaml.svg", import.meta.url).href,
  toml: new URL("./icons/toml.svg", import.meta.url).href,
  shell: new URL("./icons/console.svg", import.meta.url).href,
  sql: new URL("./icons/database.svg", import.meta.url).href,
  http: new URL("./icons/http.svg", import.meta.url).href,
  image: new URL("./icons/image.svg", import.meta.url).href,
  lock: new URL("./icons/lock.svg", import.meta.url).href,
  vue: new URL("./icons/vue.svg", import.meta.url).href,
  svelte: new URL("./icons/svelte.svg", import.meta.url).href,
  docker: new URL("./icons/docker.svg", import.meta.url).href,
  git: new URL("./icons/git.svg", import.meta.url).href,
  npm: new URL("./icons/npm.svg", import.meta.url).href,
  pnpm: new URL("./icons/pnpm.svg", import.meta.url).href,
  xml: new URL("./icons/xml.svg", import.meta.url).href,
  c: new URL("./icons/c.svg", import.meta.url).href,
  cpp: new URL("./icons/cpp.svg", import.meta.url).href,
  java: new URL("./icons/java.svg", import.meta.url).href,
  ruby: new URL("./icons/ruby.svg", import.meta.url).href,
  php: new URL("./icons/php.svg", import.meta.url).href,
  swift: new URL("./icons/swift.svg", import.meta.url).href,
  kotlin: new URL("./icons/kotlin.svg", import.meta.url).href,
  pdf: new URL("./icons/pdf.svg", import.meta.url).href,
  file: new URL("./icons/document.svg", import.meta.url).href,
};

/** Pure lookup: no imports, requests, or per-file icon modules. */
export function fileTypeFor(path: string): FileType {
  const filename = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  const exact = FILENAMES[filename];
  if (exact) return exact;
  if (filename.endsWith(".d.ts")) return "typescript-def";
  if (filename.endsWith(".tsx")) return "react";
  if (filename.endsWith(".jsx")) return "react";
  if (filename.endsWith(".vue")) return "vue";
  if (filename.endsWith(".svelte")) return "svelte";
  const extension = filename.includes(".") ? filename.slice(filename.lastIndexOf(".") + 1) : "";
  return EXTENSIONS[extension] ?? "file";
}

export function FileTypeIcon(props: { path: string }): JSX.Element {
  const type = () => fileTypeFor(props.path);
  return <img class={`workspace-file-type-icon review-file-type-icon review-file-type-${type()}`} data-file-type={type()} data-file-path={props.path} src={ICON_URLS[type()]} width="14" height="14" alt="" aria-hidden="true" draggable={false} />;
}
