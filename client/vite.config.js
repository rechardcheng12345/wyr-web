import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode, isSsrBuild }) => {
  // Follow the API's PORT from server/.env so the dev proxy can't drift from it.
  const apiPort = loadEnv(mode, path.resolve(__dirname, "../server"), "").PORT || "4000";
  // loadEnv also takes NODE_ENV from that file, and "development" there would make builds use React's dev version.
  delete process.env.VITE_USER_NODE_ENV;
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { "@": path.resolve(__dirname, "./src") },
    },
    // The server bundle carries its own (production) React, so running it needs nothing from node_modules.
    ...(isSsrBuild && { ssr: { noExternal: true }, define: { "process.env.NODE_ENV": '"production"' }, publicDir: false }),
    server: {
      port: 5173,
      proxy: { "/api": `http://localhost:${apiPort}`, "/uploads": `http://localhost:${apiPort}` },
    },
  };
});
