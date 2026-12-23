#!/usr/bin/env tsx
/*
 * D'où vient le coup ? Un voleur touché de dos, de côté et de loin, une image toutes les 50 ms au début, puis toutes les 200.
 *   tsx scripts/theheist/coups.ts [--out=/tmp/th/coups]
 */
import { mkdirSync } from "node:fs";
import { studio } from "./plateau.ts";

const out = process.argv.find((a) => a.startsWith("--out="))?.slice(6) ?? "/tmp/th/coups";
mkdirSync(out, { recursive: true });
const st = await studio();
try {
  // Où se tient le tireur, autour d'une victime sur le trottoir de la rue ; de loin, elle regarde la chaussée.
  const only = process.argv.find((a) => a.startsWith("--cas="))?.slice(6).split(",");
  for (const [name, x, y, yaw] of [["dos", -5, 0, 0], ["cote", 1.5, -4.5, 0], ["loin", -11, 0.1, -1.4]] as const) {
    if (only && !only.includes(name)) continue;
    const s = await st.open({ map: "rue", play: true, calm: true, quality: "basse", width: 800, height: 450 });
    await s.page.evaluate(([dx, dy]) => {
      const w = (window as any).__world;
      const [me, o] = [w.actors[0], w.actors.find((a: any) => a.team !== w.actors[0].team)];
      for (const t of w.things) if (t.y > 4 && t.y < 13) t.k = -1;
      Object.assign(me.body, { x: 20, y: 12.35, z: 0, vx: 0, vy: 0 });
      Object.assign(o.body, { x: 20 + dx!, y: 12.35 + dy!, z: 0, vx: 0, vy: 0, cls: 0, face: Math.atan2(-dy!, -dx!) });
      me.safe = o.safe = 0;
    }, [x, y]);
    await s.look(yaw, -0.12);
    await s.run(900);
    // Le tireur vise et tire une fois.
    await s.page.evaluate(() => {
      const [w, B] = [(window as any).__world, (window as any).__B];
      const [me, o] = [w.actors[0], w.actors.find((a: any) => a.team !== w.actors[0].team)];
      let n = 0;
      o.bot = { listen() {}, think: () => ({ b: n++ < 4 ? B.Key.Main : 0, dir: 0, yaw: B.toTurn(Math.atan2(me.body.y - o.body.y, me.body.x - o.body.x)), pitch: B.toTurn(-0.05) }) };
    });
    for (let k = 0; k < 40; k++) {
      await s.run(50, 50);
      if (k % 4 === 0 || k < 12) await s.photo(`${out}/${name}-${String(k * 50).padStart(4, "0")}.png`);
    }
    const hp = await s.world((w) => w.actors[0].hp);
    console.log(`${name} : santé ${hp}`);
  }
} finally {
  await st.close();
}
