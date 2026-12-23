#!/usr/bin/env tsx
/*
 * Huit personnages à l'écran dans une vraie partie : appels de dessin, triangles et textures, par lieu et par cran.
 *   [PERSOS=anciens] tsx scripts/theheist/foule.ts [--out=/tmp/foule] [--lieu=rue,casino,metro] [--cran=haute,moyenne,basse]
 */
import { mkdirSync } from "node:fs";
import { studio } from "./plateau.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const out = arg("out", "/tmp/foule");
mkdirSync(out, { recursive: true });
/** Où se tient celui qui regarde, et vers où. */
const SPOT = { rue: [12, 9, 0, 0], casino: [23, 9.5, 0, Math.PI / 2], metro: [16, 12.4, 1.1, 0] } as const;
const st = await studio();
try {
  for (const q of arg("cran", "haute,moyenne,basse").split(",") as ("haute" | "moyenne" | "basse")[])
    await Promise.all((arg("lieu", "rue,casino,metro").split(",") as (keyof typeof SPOT)[]).map(async (map) => {
      const s = await st.open({ map, names: ["Ana", "Bob", "Cleo", "Dan", "Eve", "Fred"], play: true, calm: true, round: 1, quality: q, width: 1280, height: 720 });
      const n = await s.page.evaluate(([x, y, z, yaw]) => {
        const w = (window as any).__world;
        const B = (window as any).__B;
        // Deux vigiles robots de plus : huit en tout.
        while (w.actors.length < 8) w.actors.push({ ...w.actors.at(-1), slot: w.actors.length, id: `r${w.actors.length}`, name: "Ronde", bot: { think: () => ({ b: 0, dir: 0, yaw: 0, pitch: 0 }), listen() {} }, body: { ...w.actors.at(-1).body } });
        w.actors.forEach((a: any, i: number) => {
          const [d, e] = i ? [3.2 + Math.floor((i - 1) / 2) * 1.5, ((i - 1) % 2 ? 1 : -1) * (0.7 + (i % 3) * 0.3)] : [0, 0];
          const cls = a.team === B.Team.Guard ? i % 2 : 2 + (i % 2);
          Object.assign(a.body, B.newBody(cls), { x: x! + Math.cos(yaw!) * d - Math.sin(yaw!) * e, y: y! + Math.sin(yaw!) * d + Math.cos(yaw!) * e, z, lamp: 1, face: yaw! + (i ? Math.PI : 0) });
          a.gone = false;
          a.safe = 0;
        });
        return w.actors.length as number;
      }, SPOT[map]);
      await s.look(SPOT[map][3], -0.1);
      await s.run(900);
      await s.photo(`${out}/${map}-${q}-${process.env.PERSOS || "vrais"}.png`);
      const r = await s.page.evaluate(() => {
        const h = (window as any).__heist;
        const i = h.stage().renderer.info;
        return { appels: i.render.calls, triangles: i.render.triangles, textures: i.memory.textures, dessines: h.scene().actors.filter((a: any) => a.seen).length };
      });
      console.log(`${map}, ${q}, ${process.env.PERSOS || "vrais"} : ${n} personnages, ${JSON.stringify(r)}`);
      await s.page.context().close();
    }));
} finally {
  await st.close();
}
