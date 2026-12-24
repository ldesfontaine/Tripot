import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vite";

/** Empreinte des modèles 3D et de leurs images : l'adresse change avec eux, le navigateur les garde un an sans redemander. */
const modeles = () => {
  const dir = join(import.meta.dirname, "public/models");
  const h = createHash("sha256");
  for (const f of readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((n) => /\.(glb|webp)$/.test(n)).sort()) h.update(f).update(readFileSync(join(dir, f)));
  return h.digest("hex").slice(0, 10);
};

const serverPort = Number(process.env.TRIPOT_PORT ?? 8787);

export default defineConfig({
  define: { __MODELES__: JSON.stringify(modeles()) },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: `http://127.0.0.1:${serverPort}` },
      "/ws": { target: `http://127.0.0.1:${serverPort}`, ws: true },
    },
  },
  // Un ouvrier charge à la demande le seul jeu dont il a besoin.
  worker: { format: "es" },
  build: {
    target: "es2022",
    // Pas d'assets inline en data: (la CSP n'autorise data: que pour les images).
    assetsInlineLimit: 0,
    sourcemap: false,
  },
});
