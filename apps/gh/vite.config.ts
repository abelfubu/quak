import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import { quakViteBuildInfo } from "../../scripts/vite-build-info.ts";

// Development-only backend for the browser transport: when set, `/api` is
// proxied to the loopback server started from apps/gh. The Origin header is
// rewritten to the backend origin because the server only accepts its own
// exact loopback origin. Production static serving needs no proxy.
const ghBackendOrigin = process.env.QUAK_GH_BACKEND_ORIGIN;

export default defineConfig(({ mode }) => ({
  define: quakViteBuildInfo(mode),
  plugins: [solid()],
  server: {
    host: "127.0.0.1",
    port: 1421,
    strictPort: true,
    proxy: ghBackendOrigin
      ? {
          "/api": {
            target: ghBackendOrigin,
            changeOrigin: true,
            headers: { Origin: ghBackendOrigin },
          },
        }
      : undefined,
  },
  resolve: { dedupe: ["solid-js"] },
}));
