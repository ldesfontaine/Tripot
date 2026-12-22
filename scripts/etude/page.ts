#!/usr/bin/env tsx
/*
 * Étude 3D : construit la page d'essai en un seul fichier, à ouvrir d'un double clic sur n'importe quel PC, sans serveur ni réseau.
 *   tsx scripts/etude/page.ts --out=<fichier.html> [--moteurs=<dossier où playcanvas est installé>]
 * Modèles et feuilles y sont rangés en base64 : `fetch` les y trouve. Rien de tout cela n'entre dans le site.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const out = resolve(arg("out", "e2e-out/etude/tripot-etude-3d.html"));
const moteurs = arg("moteurs", process.env.ETUDE_MOTEURS ?? "");
const { build } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const MODELES = ["table_cartes", "chaise", "vase", "tireur", "animations"];
const prelude = `const M = ${JSON.stringify(Object.fromEntries(MODELES.map((m) => [`/models/theheist/${m}.glb`, readFileSync(`apps/client/public/models/theheist/${m}.glb`).toString("base64")])))};
const vrai = window.fetch.bind(window);
const octets = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
window.fetch = (u, o) => {
  const a = String(u);
  const m = M[a.split("?")[0]];
  if (m) return Promise.resolve(new Response(octets(m)));
  const d = /^data:([^;,]*);base64,(.*)$/s.exec(a);
  return d ? Promise.resolve(new Response(octets(d[2]), { headers: { "Content-Type": d[1] } })) : vrai(u, o);
};`;
const r = await build({
  root: "apps/client", configFile: false, logLevel: "error", publicDir: false,
  resolve: { alias: moteurs ? { playcanvas: `${moteurs}/node_modules/playcanvas/build/playcanvas.mjs` } : {} },
  plugins: [{
    // Une entrée de plus : elle donne l'autre moteur à la page, puis la lance.
    name: "entree", resolveId: (id: string) => (id === "virtual:etude" ? "\0etude" : undefined),
    load: (id: string) => (id === "\0etude" ? `${moteurs ? `import * as autre from ${JSON.stringify(resolve("scripts/etude/moteurs/playcanvas.js"))};\nwindow.__autre = autre;` : ""}\nlance();\nfunction lance() { import(${JSON.stringify(resolve("apps/client/src/art/etude/essai.ts"))}); }` : undefined),
  }],
  build: { write: false, target: "es2022", assetsInlineLimit: 1e9, cssCodeSplit: false, modulePreload: false, chunkSizeWarningLimit: 1e6, rollupOptions: { input: "virtual:etude", output: { format: "iife", inlineDynamicImports: true, entryFileNames: "essai.js" } } },
});
const js = (Array.isArray(r) ? r[0] : r).output.filter((x: any) => x.type === "chunk").map((x: any) => x.code).join("\n");
const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Tripot, étude 3D</title></head><body><script>${prelude.replaceAll("</script", "<\\/script")}</script><script>${js.replaceAll("</script", "<\\/script")}</script></body></html>`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`${out} : ${(html.length / 1e6).toFixed(1)} Mo`);
