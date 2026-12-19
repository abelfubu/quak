import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import { quakViteBuildInfo } from "../../scripts/vite-build-info.ts";

export default defineConfig(({ mode }) => ({
  define: quakViteBuildInfo(mode),
  plugins: [solid()],
  server: { host: "127.0.0.1", port: 1421, strictPort: true },
  resolve: { dedupe: ["solid-js"] },
}));
