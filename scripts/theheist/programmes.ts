#!/usr/bin/env tsx
/*
 * Des shaders se compilent-ils en pleine partie ? Chacun fige l'image un instant. On compte les programmes à la fin de la préparation, puis
 * pendant une manche où tout ce qui peut apparaître apparaît : tirs, fusée, impulsion, coupure, événement du lieu, vol, sortie, passages.
 *   tsx scripts/theheist/programmes.ts [--lieu=casino,rue,metro] [--cran=basse,moyenne]
 */
import { studio } from "./plateau.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const st = await studio();
let bad = 0;
try {
  for (const cran of arg("cran", "basse,moyenne").split(",") as ("basse" | "moyenne")[])
    for (const map of arg("lieu", "casino,rue,metro").split(",") as ("casino" | "rue" | "metro")[]) {
      const s = await st.open({ map, names: ["Ana", "Bo", "Cléo", "Dan"], quality: cran, calm: true, width: 320, height: 180 });
      const list = (): Promise<string[]> => s.page.evaluate(() => (window as any).__heist.stage().renderer.info.programs.map((p: any) => `${p.id} ${p.name}`));
      // Les modèles et les images arrivent en temps réel.
      for (let k = 0; k < 6; k++) await s.page.waitForTimeout(500), await s.run(120, 60);
      let was = await list();
      console.log(`${map}, ${cran} : ${was.length} programmes à la fin de la préparation`);
      const step = async (name: string, ms: number, act?: (w: any, B: any) => void): Promise<void> => {
        if (act) await s.world(act);
        await s.run(ms, 60);
        const now = await list();
        const more = now.filter((p) => !was.includes(p));
        if (more.length) (bad += more.length), console.log(`  ${name} : ${more.length} de plus (${more.map((p) => p.split(" ").slice(1).join(" ")).join(", ")})`);
        was = now;
      };
      await step("début de la manche", 300, (w, B) => ((w.phase = B.Phase.Play), (w.phaseEnd = w.tick + 9000), (w.fade = 0), (w.eventAt = w.tick + 99999)));
      // Tous devant moi, à deux mètres.
      await step("les autres devant moi", 240, (w) => { const me = w.actors[0].body; w.actors.slice(1).forEach((a: any, i: number) => Object.assign(a.body, { x: me.x + Math.cos(me.face) * 2.4 + (i - 1) * 0.7, y: me.y + Math.sin(me.face) * 2.4, z: me.z })); });
      await step("fusée, impulsion, tirs", 400, (w) => { const b = w.actors[0].body; const e = (k: string, h: number, n: number) => w.events.push({ e: k, h, n, x: b.x + 1, y: b.y, z: b.z + 1, to: 0 }); for (const k of ["fire", "shot", "pulse", "flare", "hit", "smash", "land"]) e(k, 0, 1); });
      await step("assommé et relevé", 300, (w, B) => { w.actors[1].body.st = B.St.Down; });
      await step("déguisé", 240, (w) => { w.actors[2].body.k = 1; w.actors[2].body.dis = 900; });
      await step("coupure", 400, (w) => { w.cut = true; w.def.lamps.forEach((l: any, i: number) => l.mains && (w.light.lamps[i] = 0)); w.lampRev++; });
      await step("événement du lieu", 600, (w) => { w.eventOn = 1; w.eventEnd = w.tick + 900; });
      await step("rame à quai", 400, (w) => { if (w.def.id === "metro") w.eventOn = 3; });
      await step("vol et sortie ouverte", 400, (w) => { const t = w.actors.find((a: any) => a.team === 0); const p = w.prizes[0]; if (p) (p.st = 1), (p.by = t.slot), (t.bag = true); w.exit = 0; w.wide = true; });
      await step("passages ouverts", 300, (w) => { w.gates.fill(1); });
      await step("première personne", 240, () => { (window as any).__heist.press("view", true); });
      await s.page.context().close();
    }
} finally {
  await st.close();
}
console.log(bad ? `${bad} programmes compilés en pleine partie` : "Aucun programme compilé en pleine partie");
