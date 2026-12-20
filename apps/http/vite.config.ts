import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import { fileURLToPath } from "node:url";
export default defineConfig({
  optimizeDeps: { exclude: ["monaco-editor"] },
  plugins: [solid()],
  clearScreen: false,
  resolve: {
    dedupe: ["solid-js"],
    alias: [{ find: "monaco-vim", replacement: fileURLToPath(new URL("./node_modules/monaco-vim/dist/index.mjs", import.meta.url)) }, { find: "monaco-editor/esm/vs/", replacement: "monaco-editor/" }],
  },
  server: { host: "127.0.0.1", port: 1423, strictPort: true },
  build: { target: "es2022" },
  worker: { format: "es" },
});
