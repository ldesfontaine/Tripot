#!/usr/bin/env tsx
/*
 * Quelque chose apparaît-il en retard ? Image par image à 60 par seconde, dans le vrai moteur : une souris qui fait un demi-tour en un quart de seconde, une course qui longe
 * les murs, un joueur déguisé qui sort de derrière. À chaque image, tout ce que l'œil verrait et qui n'est pas dessiné est compté. L'œil ne connaît que les murs pleins, et
 * cherche quatre fois plus serré que sight.ts.   tsx scripts/theheist/retard.ts [--lieu=casino,rue,metro] [--trajets=20] [--images=1]
 */
import { blind } from "../lib/tape.mjs";
import { studio } from "./plateau.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
type Tally = { images: number; late: Record<string, { most: number; frames: number; cases: number }>; people: [number, number]; torches: [number, number]; flares: [number, number]; worst: string[] };
const st = await studio();
let bad = false;
try {
  for (const map of arg("lieu", "casino,rue,metro").split(",") as ("casino" | "rue" | "metro")[]) {
    const s = await st.open({ map, names: ["Ana", "Bo", "Cléo", "Dan"], play: true, calm: true, quality: "basse", width: 640, height: 360 });
    await s.run(200, 50);
    await s.page.waitForTimeout(3500);
    await s.run(300, 50);
    await blind(s.page, true);
    await s.page.evaluate(() => {
      const w = window as any;
      const B = w.__B;
      const stage = w.__heist.stage();
      const scene = w.__heist.scene();
      const { map, actors, light } = scene;
      const { space } = B.loadMap(map.id, map.small);
      const { sight } = stage;
      const OPAQUE = new Set(["mur", "salon", "coulisse", "cloison", "dalle", "podium", "paravent", "ilot", "facade", "boutique", "hotel", "cabane", "pigeonnier", "conteneur", "quai", "tunnel", "carrelage", "technique", "panneau"]);
      const walls = new B.Walls(map.w, map.d, map.solids.filter((q: any) => OPAQUE.has(q.look) && !q.clear && !q.soft));
      const rng = new B.Rng(11);
      const guard = B.CLASSES[0].torch;
      let now = performance.now() + 5000;
      const T = { images: 0, late: {}, people: [0, 0], torches: [0, 0], flares: [0, 0], worst: [] } as any;
      const running = new Map<any, number>();
      const free = (x: number, y: number, z: number): boolean => { let ok = true; space.near(x, y, 0.32, (q: any) => void (ok &&= z + 1.6 < q.z0 || z + 0.25 > q.z1)); return ok; };
      /** Boîtes des pièces fixes : leurs points extrêmes, resserrés à 12 cm. */
      const dense = new Map<any, Float32Array>();
      const pointsOf = (i: any): Float32Array => {
        let p = dense.get(i);
        if (p) return p;
        const lo = [1e9, 1e9, 1e9];
        const hi = [-1e9, -1e9, -1e9];
        for (let k = 0; k < i.pts.length; k++) (lo[k % 3] = Math.min(lo[k % 3]!, i.pts[k])), (hi[k % 3] = Math.max(hi[k % 3]!, i.pts[k]));
        const n = [0, 1, 2].map((a) => Math.min(16, Math.max(2, Math.ceil((hi[a]! - lo[a]!) / 0.12) + 1)));
        const out: number[] = [];
        for (let a = 0; a < n[0]!; a++) for (let b = 0; b < n[1]!; b++) for (let c = 0; c < n[2]!; c++) if (!a || !b || !c || a === n[0]! - 1 || b === n[1]! - 1 || c === n[2]! - 1) out.push(lo[0]! + ((hi[0]! - lo[0]!) * a) / (n[0]! - 1), lo[1]! + ((hi[1]! - lo[1]!) * b) / (n[1]! - 1), lo[2]! + ((hi[2]! - lo[2]!) * c) / (n[2]! - 1));
        dense.set(i, (p = Float32Array.from(out)));
        return p;
      };
      /** Ce point tombe-t-il à l'image, sans mur devant ? */
      const v = stage.camera.position.clone();
      const seen = (p: Float32Array): boolean => {
        const c = stage.camera.position;
        for (let k = 0; k < p.length; k += 3) {
          const [x, y, z] = [p[k]!, p[k + 1]!, p[k + 2]!];
          v.set(x, z, -y).project(stage.camera);
          if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || v.z > 1) continue;
          const f = 1 - 0.02 / Math.max(0.1, Math.hypot(x - c.x, y + c.z, z - c.y));
          if (!walls.blocks(c.x, -c.z, c.y, c.x + (x - c.x) * f, -c.z + (y + c.z) * f, c.y + (z - c.y) * f)) return true;
        }
        return false;
      };
      const body = (a: any): Float32Array => Float32Array.from([0.2, 0.8, 1.2, 1.5].flatMap((h) => [[0, 0], [0.18, 0], [-0.18, 0], [0, 0.18], [0, -0.18]].flatMap(([x, y]) => [a.x + x!, a.y + y!, a.z + h])));
      w.__image = (me: { x: number; y: number; z: number; yaw: number }, others: any[], glow: any | null) => {
        Object.assign(actors[0], { seen: true, vis: 1, k: -1, st: 0, x: me.x, y: me.y, z: me.z, face: me.yaw, pitch: 0, duck: false, air: false, speed: 5.6, cls: 0, lamp: true });
        actors.slice(1).forEach((a: any, i: number) => Object.assign(a, others[i] ?? { seen: false }));
        light.torches = [actors[0], ...actors.slice(1).filter((a: any) => a.seen && a.lamp && a.k < 0)].map((a: any) => ({ slot: a.slot, x: a.x, y: a.y, z: a.z + 1.3, yaw: a.face, pitch: -0.05, range: guard.range, cos: Math.cos(guard.half), power: guard.power }));
        scene.glows = glow ? [glow] : [];
        now += 1000 / 60;
        stage.frame(scene, now, 1000 / 60, { yaw: me.yaw, pitch: -0.08 }, actors[0].slot, null, null, scene.tick);
        T.images++;
        const note = (key: any, kind: string, name: string): void => {
          const n = (running.get(key) ?? 0) + 1;
          running.set(key, n);
          const l = (T.late[kind] ??= { most: 0, frames: 0, cases: 0 });
          l.frames++;
          if (n === 1) l.cases++;
          if (n > l.most) (l.most = n), T.worst.push(`${n} images : ${name}, œil en (${stage.camera.position.x.toFixed(1)} ; ${(-stage.camera.position.z).toFixed(1)} ; ${stage.camera.position.y.toFixed(1)})`);
        };
        const check = (i: any, kind: string, name: string): void => { if (i.shown || !seen(pointsOf(i))) running.delete(i); else note(i, kind, name); };
        for (const f of sight.fixed) f.items.forEach((i: any, n: number) => check(i, "décor", `${f.mesh.name || `mobilier de ${Math.round((f.mesh.geometry.index?.count ?? f.mesh.geometry.attributes.position.count) / 3)} triangles`} n° ${n} en (${i.ball.center.x.toFixed(1)} ; ${(-i.ball.center.z).toFixed(1)})`));
        for (const t of sight.tiled) t.items.forEach((i: any, n: number) => { /* Vu mais trop fin d'ici pour partir (THIN) : ce n'est pas un retard. */ if (t.sent[n] || (i.shown && !t.cells[n].n[0]) || !seen(i.pts)) running.delete(i); else note(i, "décor", `${t.mesh.name}, carreau ${n} en (${i.ball.center.x.toFixed(1)} ; ${(-i.ball.center.z).toFixed(1)} ; ${i.ball.center.y.toFixed(1)})`); });
        for (const i of sight.places) check(i, "décor", "bouche d'aération");
        for (const p of sight.parts) if (p.item.shown || !seen(p.item.pts)) running.delete(p.item); else note(p.item, "décor", "pan d'habillage");
        sight.things.forEach((i: any, key: string) => { if (key[0] === "a" && !(actors[Number(key.slice(1))]?.k >= 0)) return; if (i.shown || !seen(pointsOf(i))) running.delete(key); else note(key, key[0] === "a" ? "joueur déguisé" : "objet", `${B.PROPS[i.k].id} ${key}`); });
        // Personnages, torches, fusée : dessinés à l'image même où ils se voient ?
        const drawn: [number, number][] = [];
        stage.people.group.traverse((m: any) => { if (!m.isInstancedMesh || !m.visible) return; for (let n = 0; n < m.count; n++) drawn.push([m.instanceMatrix.array[n * 16 + 12], -m.instanceMatrix.array[n * 16 + 14]]); });
        // Un équipier collé à la caméra est effacé exprès (stage.ts) ; un adversaire, jamais.
        const stuck = (a: any): boolean => stage.blur[a.slot] === 1;
        for (const a of actors.slice(1)) if (a.seen && a.k < 0 && !stuck(a) && seen(body(a))) (T.people[0]++, drawn.some(([x, y]) => Math.hypot(x - a.x, y - a.y) < 0.005) || T.people[1]++);
        for (const t of light.torches) (T.torches[0]++, stage.place.light.uniforms.uTorchAt.value.some((q: any) => q.w > 0 && Math.hypot(q.x - t.x, q.y - t.y) < 0.01) || T.torches[1]++);
        if (glow && seen(Float32Array.from([glow.x, glow.y, glow.z]))) (T.flares[0]++, stage.fx.mesh.visible && Math.abs(stage.fx.at.getX(0) - glow.x) < 0.01 || T.flares[1]++);
      };
      w.__bilan = T;
      w.__trajet = (kind: number) => {
        // Un départ où l'on tient debout.
        let [x, y, z] = [0, 0, 0];
        do { [x, y] = [1 + rng.next() * (map.w - 2), 1 + rng.next() * (map.d - 2)]; z = space.groundAt(x, y, rng.next() < 0.25 ? 5.6 : 1.4, 0.2); } while (!free(x, y, z) || z < -0.05);
        let yaw = rng.next() * 6.283;
        let dir = yaw;
        // Trois autres : un vigile et un voleur qui courent, un joueur déguisé en chaise ou en caisse qui glisse le long d'un mur.
        const others = [0, 1, 2].map((i) => { let [ox, oy] = [x, y]; for (let k = 0; k < 40; k++) { const a = rng.next() * 6.283; const d = 3 + rng.next() * 6; ox = x + Math.cos(a) * d; oy = y + Math.sin(a) * d; if (ox > 1 && oy > 1 && ox < map.w - 1 && oy < map.d - 1 && free(ox, oy, z)) break; } return { seen: true, vis: 1, away: false, gone: false, st: 0, x: ox, y: oy, z, face: rng.next() * 6.283, pitch: 0, duck: false, air: false, speed: 5.6, cls: i, lamp: i === 0, k: i === 2 ? B.PROPS.findIndex((p: any) => p.id === "caisse") : -1, pdir: 0 }; });
        const step = (p: { x: number; y: number }, a: number, v: number): number => { for (let k = 0; k < 8; k++) { const b = a + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5; const [nx, ny] = [p.x + Math.cos(b) * v, p.y + Math.sin(b) * v]; if (nx > 0.8 && ny > 0.8 && nx < map.w - 0.8 && ny < map.d - 0.8 && free(nx, ny, z)) return (p.x = nx), (p.y = ny), b; } return a + 2; };
        const me = { x, y, z, yaw };
        const glow = { x: others[0]!.x, y: others[0]!.y, z: z + 0.7, r: B.FLARE.r, power: B.FLARE.power, kind: 1, left: 60 };
        stage.sight.frame(stage.camera, stage.frustum, 0.5, true);
        running.clear();
        for (let n = 0; n < 90; n++) {
          // 0 : souris seule, 720° par seconde par à-coups ; 1 : course ; 2 : course et souris ensemble.
          if (kind !== 1 && n % 30 < 15) yaw += 0.21;
          if (kind) dir = step(me, dir, 5.6 / 60);
          me.yaw = kind === 1 ? dir : yaw;
          for (const o of others) (o.face = step(o, o.face, (o.k >= 0 ? 2.4 : 5.6) / 60)), (o.pdir = o.face);
          w.__image(me, others, glow);
        }
      };
    });
    const paths = Number(arg("trajets", "20"));
    for (let i = 0; i < paths; i++) await s.page.evaluate((k) => (window as any).__trajet(k), i % 3);
    const t = await s.page.evaluate(() => (window as any).__bilan as Tally);
    console.log(`${map} : ${t.images} images, ${paths} trajets`);
    for (const k of ["joueur déguisé", "objet", "décor"]) { const l = t.late[k]; console.log(`  ${k.padEnd(15)} ${l ? `${l.most} images de retard au pire, ${l.cases} fois, ${l.frames} images en tout` : "aucun retard"}`); bad ||= !!l && l.most > (k === "décor" ? 2 : 0); }
    for (const [k, [n, no]] of [["personnages", t.people], ["torches", t.torches], ["fusée", t.flares]] as const) console.log(`  ${k.padEnd(15)} vus dans ${n} images, absents ${no}`), (bad ||= no > 0);
    for (const l of t.worst.slice(-4)) console.log(`    ${l}`);
    await s.page.context().close();
  }
} finally {
  await st.close();
}
process.exit(bad ? 1 : 0);
