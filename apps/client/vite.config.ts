import { defineConfig } from "vite";

const serverPort = Number(process.env.TRIPOT_PORT ?? 8787);

export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: `http://127.0.0.1:${serverPort}` },
      "/ws": { target: `http://127.0.0.1:${serverPort}`, ws: true },
    },
  },
  build: {
    target: "es2022",
    // Pas d'assets inline en data: (la CSP n'autorise data: que pour les images).
    assetsInlineLimit: 0,
    sourcemap: false,
  },
});
