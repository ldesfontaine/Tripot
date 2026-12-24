#!/usr/bin/env tsx
/*
 * Les personnages dans le jeu, toujours aux mêmes places du casino : par les yeux, derrière l'épaule, et les autres de près comme de loin.
 *   tsx scripts/theheist/gens.ts --out=<dossier> [--q=haute] [--vues=yeux-tireur,dos-ombre,face-voleur] [--w=1280 --h=720]
 * Une ligne par image : dessins et triangles.
 */
import { mkdirSync } from "node:fs";
import { studio } from "./plateau.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const arg = (k: string, d = ""): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
type Qui = "Tireur" | "Costaud" | "Ombre" | "Technicien";
interface Vue {
  moi: Qui;
  /** x, y, cap et hausse (degrés). */
  at: [number, number, number, number];
  yeux?: boolean;
  lampe?: boolean;
  /** Un adversaire : classe, distance devant moi, où il regarde par rapport à moi (0 : vers moi). */
  autre?: [Qui, number, number];
  touches?: string[];
  /** Champ de vision réglé par le joueur (degrés, en largeur). */
  champ?: number;
}
const VUES: Record<string, Vue> = {
  "yeux-tireur": { moi: "Tireur", at: [20.0, 3.6, 8, -8], yeux: true, lampe: true },
  "yeux-costaud": { moi: "Costaud", at: [20.0, 3.6, 8, -8], yeux: true, lampe: true },
  "yeux-technicien": { moi: "Technicien", at: [20.0, 3.6, 8, -8], yeux: true },
  "yeux-bas": { moi: "Tireur", at: [20.0, 3.6, 8, -60], yeux: true, lampe: true },
  "yeux-bas-ombre": { moi: "Ombre", at: [20.0, 3.6, 8, -60], yeux: true },
  "yeux-ombre": { moi: "Ombre", at: [20.0, 3.6, 8, -25], yeux: true },
  "yeux-mur": { moi: "Tireur", at: [20.0, 0.93, -90, -5], yeux: true, lampe: true },
  "yeux-mur-biais": { moi: "Costaud", at: [20.0, 0.93, -40, -5], yeux: true, lampe: true },
  "yeux-haut": { moi: "Tireur", at: [20.0, 3.6, 8, 40], yeux: true, lampe: true },
  "yeux-accroupi": { moi: "Technicien", at: [20.0, 3.6, 8, -8], yeux: true, touches: ["duck"] },
  "yeux-large": { moi: "Tireur", at: [20.0, 3.6, 8, -8], yeux: true, lampe: true, champ: 110 },
  "yeux-etroit": { moi: "Tireur", at: [20.0, 3.6, 8, -8], yeux: true, lampe: true, champ: 80 },
  "yeux-noir": { moi: "Tireur", at: [14.3, 12.5, 200, -10], yeux: true, lampe: false },
  // Le même voleur caché, puis éclairé pour le serveur : ses avant-bras et son arme doivent le dire.
  "yeux-cache-technicien": { moi: "Technicien", at: [14.3, 12.5, 200, -10], yeux: true },
  "yeux-cache-ombre": { moi: "Ombre", at: [14.3, 12.5, 200, -25], yeux: true },
  "dos-tireur": { moi: "Tireur", at: [20.0, 3.6, 8, -8], lampe: true },
  "dos-costaud": { moi: "Costaud", at: [20.0, 3.6, 8, -8], lampe: true },
  "dos-ombre": { moi: "Ombre", at: [20.0, 3.6, 8, -8] },
  "dos-technicien": { moi: "Technicien", at: [20.0, 3.6, 8, -8] },
  "dos-noir": { moi: "Ombre", at: [14.3, 12.5, 28, -8] },
  "dos-colle-1": { moi: "Ombre", at: [23.5, 3.2, 8, -8], autre: ["Costaud", -2.3, 180] },
  "dos-colle-2": { moi: "Ombre", at: [23.5, 3.2, 8, -8], autre: ["Costaud", -2.6, 150] },
  "dos-colle-3": { moi: "Ombre", at: [23.5, 3.2, 8, -8], autre: ["Tireur", -2.5, 20] },
  "dos-colle-4": { moi: "Ombre", at: [23.5, 3.2, 8, -8], autre: ["Tireur", -2.8, 180] },
  "dos-colle-noir": { moi: "Tireur", at: [14.3, 12.5, 28, -8], lampe: false, autre: ["Ombre", -2.5, 180] },
  "dos-mur-1": { moi: "Technicien", at: [20.0, 1.35, 90, -8] },
  "dos-mur-2": { moi: "Technicien", at: [20.0, 1.75, 90, -8] },
  "dos-mur-3": { moi: "Technicien", at: [20.0, 2.0, 90, -8] },
  "face-ombre": { moi: "Tireur", at: [20.0, 3.6, 8, -4], lampe: true, autre: ["Ombre", 3.2, 20] },
  "face-technicien": { moi: "Tireur", at: [20.0, 3.6, 8, -4], lampe: true, autre: ["Technicien", 3.2, 20] },
  "face-tireur": { moi: "Ombre", at: [20.0, 3.6, 8, -4], autre: ["Tireur", 3.2, 20] },
  "face-costaud": { moi: "Ombre", at: [20.0, 3.6, 8, -4], autre: ["Costaud", 3.2, 20] },
  "loin-voleur": { moi: "Tireur", at: [2.5, 2, 0, -2], lampe: true, autre: ["Ombre", 20, 60] },
  "loin-vigile": { moi: "Ombre", at: [2.5, 2, 0, -2], autre: ["Tireur", 20, 60] },
};
const out = arg("out", "gens");
mkdirSync(out, { recursive: true });
const st = await studio();
try {
  const open = (round: number) => st.open({ map: "casino", names: ["Ana", "Bob"], round, play: true, calm: true, quality: arg("q", "haute") as "haute", width: Number(arg("w", "1280")), height: Number(arg("h", "720")) });
  const names = arg("vues", Object.keys(VUES).join(",")).split(",");
  // Vigile et voleur n'ont pas le même écran : une page pour chaque camp. À deux, le premier joueur est vigile à la première manche (guardsOf).
  for (const guard of [true, false]) {
    const mine = names.filter((n) => ["Tireur", "Costaud"].includes(VUES[n.split("@")[0]!]!.moi) === guard);
    if (!mine.length) continue;
    const s = await open(guard ? 0 : 1);
    await s.page.addStyleTag({ content: ".heist-hud, .heist-veil, .heist-gloom, .heist-board, .heist-held, .heist-chat { visibility: hidden !important }" });
    for (let i = 0; i < 80 && !(await s.page.evaluate(() => { const t = (window as any).__heist.stage(); return !!t.people && (!t.salle || (!!t.salle.group.parent && t.probeAt === 0)); })); i++) await s.run(60, 60), await s.page.waitForTimeout(250);
    let eyes = false;
    for (const nom of mine) {
      // nom@droite/haut/devant/centre/bout : essaie une autre place des mains (hands.ts).
      const [cle, cadre] = nom.split("@") as [string, string?];
      const v = VUES[cle]!;
      if (cadre) await s.page.evaluate(async ([c, k]) => { const { HOLD } = await (Function("return import('/src/games/theheist/hands.ts')")() as Promise<any>); (c as number[]).forEach((x, i) => (HOLD[(window as any).__B.Cls[k as string]][i] = x)); }, [cadre.split("/").map(Number), VUES[cle]!.moi] as const);
      await s.page.evaluate(([v]) => {
        const [w, B] = [(window as any).__world, (window as any).__B];
        const me = w.actors[0];
        const foe = w.actors.find((a: any) => a.team !== me.team);
        const [x, y, cap] = [v.at[0], v.at[1], (v.at[2] * Math.PI) / 180];
        (window as any).__each = () => {
          me.body.cls = B.Cls[v.moi];
          Object.assign(me.body, { x, y, z: 0, vx: 0, vy: 0, vz: 0, k: -1, lamp: !!v.lampe });
          w.actors.slice(1).forEach((a: any, i: number) => Object.assign(a.body, { x: 2 + i, y: 38, z: 0, k: -1 }));
          if (v.autre && foe) {
            const [q, d, t] = v.autre;
            foe.body.cls = B.Cls[q];
            const face = cap + Math.PI + (t * Math.PI) / 180;
            Object.assign(foe.body, { x: x + Math.cos(cap) * d, y: y + Math.sin(cap) * d, z: 0, face, lamp: true });
            foe.aim = { b: 0, dir: 0, yaw: B.toTurn(face), pitch: B.toTurn(-0.05) };
            foe.bot = { think: () => ({ b: 0, dir: 0, yaw: B.toTurn(face), pitch: B.toTurn(-0.05) }), listen() {} };
          }
        };
      }, [v] as const);
      await s.look((v.at[2] * Math.PI) / 180, (v.at[3] * Math.PI) / 180);
      if (!!v.yeux !== eyes) await s.press("view", true), await s.run(120, 40), await s.press("view", false), (eyes = !eyes);
      await s.page.evaluate((c) => { if (c) localStorage.setItem("tripot.theheist.champ", String(c)); else localStorage.removeItem("tripot.theheist.champ"); (window as any).__heist.stage().refit(); }, v.champ ?? 0);
      for (const t of v.touches ?? []) await s.press(t, true);
      await s.run(1100, 50);
      const r = await s.page.evaluate(async () => {
        const p = (await (Function("return import('/src/perf.ts')")() as Promise<any>)).readPerf();
        const sc = (window as any).__heist.scene();
        return `${p.calls} dessins, ${p.triangles} triangles, ${p.level}, vus : ${sc.actors.filter((a: any) => a.seen).length}, par les yeux : ${(window as any).__heist.stage().inside}, lumière du serveur : ${(window as any).__heist.net().self.lit}, jugé : ${(window as any).__heist.stage().judged}`;
      });
      await s.photo(`${out}/${nom.replaceAll("/", "_")}.png`);
      console.log(`${nom} : ${r}`);
      for (const t of v.touches ?? []) await s.press(t, false);
    }
    await s.page.close();
  }
} finally {
  await st.close();
}
