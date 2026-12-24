#!/usr/bin/env tsx
/*
 * L'image, avant le halo, ne contient que des nombres : un seul pixel fautif, et le halo en fait une tache. On passe dans chaque lieu, sur une carte
 * graphique qui ne pardonne rien (lib/strict-gl.ts), et on compte.
 *   tsx scripts/theheist/sain.ts [--lieu=casino,rue,metro] [--vues=plantes] [--doux] [--photo=dossier]
 * --doux : la carte d'ici, telle quelle.
 */
import { strictGl, type Sain } from "../lib/strict-gl.ts";
import { studio } from "./plateau.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const photo = arg("photo", "");
type Eye = [name: string, x: number, y: number, z: number, yaw: number, pitch: number];
const EYES: Record<string, Eye[]> = {
  casino: [["plantes", 20, 3.6, 0, 0.14, -0.35], ["escalier", 14, 14, 0, 2.6, 0.12], ["salle", 23, 12, 0, 1.57, 0.35], ["balcon", 10, 5, 3.6, 0.7, 0.15], ["mezzanine", 39, 5, 3.6, 2.4, 0.2], ["bar", 40, 18, 0, 3.1, 0]],
  rue: [["grande rue", 17.5, 7.9, 0, 2.6, 0.1], ["galerie", 24, 3, 0, 0.5, 0], ["ruelle", 10, 25, 0, 0, 0.1]],
  metro: [["quai", 20, 11, 1.1, 0.4, 0], ["bout du quai", 52, 9, 1.1, 0.2, 0], ["quai nord", 6, 24, 1.1, 3, 0]],
};
const st = await studio({ init: process.argv.includes("--doux") ? undefined : strictGl });
let wrong = 0;
try {
  for (const map of arg("lieu", "casino,rue,metro").split(",") as ("casino" | "rue" | "metro")[]) {
    const s = await st.open({ map, names: ["Ana", "Bo"], quality: "moyenne", width: 800, height: 450, play: true, calm: true });
    // Le lieu entier arrive en temps réel.
    for (let k = 0; k < 6; k++) await s.page.waitForTimeout(500), await s.run(60, 60);
    const only = arg("vues", "");
    for (const [name, x, y, z, yaw, pitch] of EYES[map]!.filter(([n]) => !only || only.split(",").includes(n))) {
      await s.page.evaluate(([x, y, z, yaw, pitch]) => {
        (window as any).__each = (w: any) => { Object.assign(w.actors[0].body, { x, y, z, vx: 0, vy: 0, vz: 0 }); Object.assign(w.actors[1].body, { x: x! + Math.cos(yaw!) * 3, y: y! + Math.sin(yaw!) * 3, z }); };
        Object.assign((window as any).__heist.look, { yaw, pitch });
      }, [x, y, z, yaw, pitch]);
      await s.run(500, 50);
      const r = await s.page.evaluate((): Sain => {
        const g = (window as any).__heist.stage();
        const t = g.post.scenePass;
        const { width: w, height: h } = t;
        const px = new Uint16Array(w * h * 4);
        g.renderer.readRenderTargetPixels(t, 0, 0, w, h, px);
        const out: Sain = { bad: 0, huge: 0, below: 0, pixels: w * h, at: [] };
        const half = (v: number): number => { const e = (v >> 10) & 31; return v & 0x8000 ? 0 : e ? 2 ** (e - 15) * (1 + (v & 1023) / 1024) : ((v & 1023) / 1024) * 2 ** -14; };
        const top = (i: number): number => Math.max(half(px[i * 4]!), half(px[i * 4 + 1]!), half(px[i * 4 + 2]!));
        for (let i = 0; i < w * h; i++) {
          let [bad, below, who] = [false, false, ""];
          for (let k = 0; k < 3; k++) {
            const v = px[i * 4 + k]!;
            if ((v & 0x7c00) === 0x7c00) (bad = true), (who += "rgb"[k]);
            else if (v > 0x8000) below = true;
          }
          // Un éclat : très clair, et tout sombre à quelques pixels de là.
          const x = i % w, y = Math.floor(i / w);
          if (!bad && x > 4 && y > 4 && x < w - 5 && y < h - 5 && top(i) > 5) {
            let dark = 0;
            for (const [a, b] of [[4, 0], [-4, 0], [0, 4], [0, -4], [3, 3], [-3, 3], [3, -3], [-3, -3]] as const) if (top(i + a + b * w) < 1) dark++;
            if (dark >= 6) out.huge++;
          }
          if (bad) out.bad++, out.at.length < 6 && out.at.push([i % w, h - 1 - Math.floor(i / w), who]);
          else if (below) out.below++;
        }
        return out;
      });
      wrong += r.bad;
      console.log(`${map}, ${name} : ${r.bad} pixels fautifs sur ${r.pixels}, ${r.huge} éclats isolés, ${r.below} négatifs${r.at.length ? ` ; ${r.at.map((a) => a.join(" ")).join(" | ")}` : ""}`);
      if (photo) await s.photo(`${photo}/${map}-${name.replaceAll(" ", "-")}.jpg`);
    }
    await s.page.context().close();
  }
} finally {
  await st.close();
}
if (wrong) process.exitCode = 1;
