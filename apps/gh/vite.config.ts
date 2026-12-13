import { defineConfig } from "vite";
import solid from "vite-plugin-solid";

export default defineConfig({
  plugins: [solid()],
  server: { host: "127.0.0.1", port: 1421, strictPort: true },
  resolve: { dedupe: ["solid-js"] },
});
