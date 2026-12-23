#!/usr/bin/env tsx
/*
 * Étude : la simulation de TheStick face à trois moteurs physiques. Quatre combattants et huit objets dans la même arène ; on mesure un
 * pas de 1/60 s, une copie de l'état, et un retour en arrière de 24 pas, ce que demande la prédiction à 300 ms.
 *   ETUDE_MOTEURS=<dossier où planck, matter-js et rapier sont installés> tsx scripts/etude/moteurs/physique.ts
 * Les moteurs ne font ici que gravité et collisions : ni coups, ni sauts, ni plateformes à traverser, qui resteraient à écrire.
 */
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ARENAS, createWorld, stepFighter, stepWorld } from "../../../packages/shared/src/games/thestick/index.ts";
import { envAt } from "../../../packages/shared/src/games/thestick/hazards.ts";
import { robotKeys } from "../../../packages/shared/src/games/thestick/robot.ts";

const dir = resolve(process.env.ETUDE_MOTEURS ?? "node_modules");
const need = createRequire(`${dir}/x.js`);
const load = async (n: string): Promise<any> => import(pathToFileURL(need.resolve(n)).href);
const arena = "cirque" in ARENAS ? "cirque" : Object.keys(ARENAS)[0]!;
const PAS = 3000;
const median = (a: number[]): number => a.sort((x, y) => x - y)[a.length >> 1]!;
const us = (f: () => void, n = PAS): number => {
  const r: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = performance.now();
    f();
    r.push((performance.now() - t) * 1000);
  }
  return median(r);
};
const rows: Record<string, string | number>[] = [];
const dit = (nom: string, pas: number, copie: number, retour: number, note: string): void => void rows.push({ moteur: nom, "un pas (µs)": +pas.toFixed(1), "copie de l'état (µs)": +copie.toFixed(1), "retour de 24 pas (µs)": +retour.toFixed(0), note });

// --- Le nôtre, coups, objets et événements compris ---
{
  let seed = 7;
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const w = createWorld(["a", "b", "c", "d"].map((id, color) => ({ id, name: id, color })), { mode: "ffa", lives: 99, roundSec: 6000, items: true, events: true, arena } as never, 5);
  const keys = [0, 0, 0, 0];
  const mind = { random, greed: 0.5, caution: 0.7 };
  const pas: number[] = [];
  for (let i = 0; i < PAS; i++) {
    const env = envAt(ARENAS[arena]!, w.hazard, w.tick, w.wheel);
    const view = { arena, tick: w.tick, solids: env.solids, hazard: w.hazard, fighters: w.fighters, items: w.items, friends: () => false };
    for (let k = 0; k < 4; k++) keys[k] = robotKeys(view, k, keys[k]!, mind);
    const t = performance.now();
    stepWorld(w, keys);
    pas.push((performance.now() - t) * 1000);
  }
  const env = envAt(ARENAS[arena]!, w.hazard, w.tick, w.wheel);
  // Le client ne rejoue que son bonhomme : c'est ce que permet une simulation à nous.
  const retour = us(() => { const f = { ...w.fighters[0]! }; for (let i = 0; i < 24; i++) stepFighter(f, keys[0]!, env); }, 800);
  dit("le nôtre", median(pas), us(() => void structuredClone({ ...w, history: [] }), 800), retour, "règles complètes ; le client rejoue un seul bonhomme");
}
const solids = envAt(ARENAS[arena]!, null, 0, 0).solids.map((s) => ({ x: (s.x + s.w / 2) / 50, y: -(s.y + s.h / 2) / 50, w: s.w / 50, h: s.h / 50 }));
const corps = [...Array.from({ length: 4 }, (_, i) => ({ x: 8 + i * 4, y: 2, w: 0.68, h: 1.56, raide: true })), ...Array.from({ length: 8 }, (_, i) => ({ x: 6 + i * 2, y: 4, w: 0.5, h: 0.5, raide: false }))];

{
  const { World, Box, Vec2 } = await load("planck");
  const neuf = (): any => {
    const w = new World({ gravity: new Vec2(0, -52) });
    for (const s of solids) w.createBody({ position: new Vec2(s.x, s.y) }).createFixture({ shape: new Box(s.w / 2, s.h / 2) });
    for (const c of corps) w.createBody({ type: "dynamic", position: new Vec2(c.x, c.y), fixedRotation: c.raide, allowSleep: false }).createFixture({ shape: new Box(c.w / 2, c.h / 2), density: 1 });
    return w;
  };
  const w = neuf();
  const copie = (): any[] => { const o: any[] = []; for (let b = w.getBodyList(); b; b = b.getNext()) o.push([b, { ...b.getPosition() }, b.getAngle(), { ...b.getLinearVelocity() }, b.getAngularVelocity()]); return o; };
  dit("Planck (Box2D en JS)", us(() => w.step(1 / 60)), us(() => void copie(), 800), us(() => { const s = copie(); for (let i = 0; i < 24; i++) w.step(1 / 60); for (const [b, p, a, v, r] of s) b.setTransform(p, a), b.setLinearVelocity(v), b.setAngularVelocity(r); }, 400), "JS pur ; rejoue tout le monde, contacts perdus au retour");
}
{
  const M = (await load("matter-js")).default;
  const e = M.Engine.create();
  M.Composite.add(e.world, solids.map((s) => M.Bodies.rectangle(s.x * 50, -s.y * 50, s.w * 50, s.h * 50, { isStatic: true })));
  M.Composite.add(e.world, corps.map((c) => M.Bodies.rectangle(c.x * 50, -c.y * 50, c.w * 50, c.h * 50, c.raide ? { inertia: Infinity } : {})));
  const lire = (): any[] => e.world.bodies.filter((b: any) => !b.isStatic).map((b: any) => [b, { ...b.position }, b.angle, { ...b.velocity }, b.angularVelocity]);
  dit("Matter", us(() => M.Engine.update(e, 1000 / 60)), us(() => void lire(), 800), us(() => { const s = lire(); for (let i = 0; i < 24; i++) M.Engine.update(e, 1000 / 60); for (const [b, p, a, v, r] of s) M.Body.setPosition(b, p), M.Body.setAngle(b, a), M.Body.setVelocity(b, v), M.Body.setAngularVelocity(b, r); }, 400), "JS pur ; dernière version en 2024");
}
{
  const R = (await load("@dimforge/rapier2d-compat")).default;
  await R.init();
  const w = new R.World({ x: 0, y: -52 });
  for (const s of solids) w.createCollider(R.ColliderDesc.cuboid(s.w / 2, s.h / 2), w.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(s.x, s.y)));
  for (const c of corps) w.createCollider(R.ColliderDesc.cuboid(c.w / 2, c.h / 2), w.createRigidBody(((d: any) => (c.raide ? d.lockRotations() : d))(R.RigidBodyDesc.dynamic().setTranslation(c.x, c.y).setCanSleep(false))));
  dit("Rapier (WebAssembly)", us(() => w.step()), us(() => void w.takeSnapshot(), 800), us(() => { const s = w.takeSnapshot(); const v = R.World.restoreSnapshot(s); for (let i = 0; i < 24; i++) v.step(); v.free(); }, 400), "interdit par la CSP actuelle ; 1 Mo de plus");
}
console.log(`Arène ${arena}, ${solids.length} solides, ${corps.length} corps, médiane de ${PAS} pas, Node ${process.version}`);
console.table(rows);
