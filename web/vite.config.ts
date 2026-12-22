import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const backend = "http://127.0.0.1:8080";
const proxy = {
  "/api": { target: backend, ws: true },
  "/healthz": { target: backend },
  "/onebot": { target: backend, ws: true },
};

function preloadGateFont(): Plugin {
  return {
    name: "preload-gate-font",
    apply: "build",
    transformIndexHtml(_html, context) {
      const font = Object.keys(context.bundle ?? {}).find(
        (file) => file.includes("inter-latin-wght") && file.endsWith(".woff2"),
      );
      if (!font) return [];
      return [{
        tag: "link",
        attrs: {
          rel: "preload", as: "font", type: "font/woff2", crossorigin: "", href: `/${font}`,
        },
        injectTo: "head" as const,
      }];
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadGateFont()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  build: {
    outDir: "../src/muse_connect/web/static",
    emptyOutDir: true,
    modulePreload: { polyfill: false },
    rollupOptions: { output: { manualChunks: { "react-runtime": ["react", "react-dom/client"] } } },
  },
  server: { proxy },
  preview: { proxy },
});
