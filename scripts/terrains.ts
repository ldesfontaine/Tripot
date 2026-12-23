/*
 * Planches de terrains à la graine, dessinées sans navigateur.
 *   tsx scripts/terrains.ts silhouettes sortie.png [par famille] [joueurs] [familles] [première graine]
 *   tsx scripts/terrains.ts decor       sortie.png [nombre] [joueurs] [familles] [graine du tirage] [lignes, ex. 0/3 : une sur trois]
 * « decor » tire les terrains comme le jeu : au hasard, contrôlés, sans choisir les plus beaux.
 */
import { writeFileSync } from "node:fs";
import { Raster, sheet } from "./lib/raster.ts";
import { Body } from "../apps/client/src/games/thestick/body.ts";
import { Brush } from "../apps/client/src/games/thestick/brush.ts";
import { bright, drawStickman } from "../apps/client/src/games/thestick/figures.ts";
import { backdrop, foreground, frameFor, stage, toneFor } from "../apps/client/src/games/thestick/flat.ts";
import { drawLoose } from "../apps/client/src/games/thestick/things.ts";
import { Drawing, FAMILIES, FAMILY_IDS, arenaOf, clocked, createWorld, envAt, stepWorld, terrainId } from "../packages/shared/src/index.ts";

const [mode = "silhouettes", out = "terrains.png", count = "", players = "4", chosen = "", from = "1", share = "0/1"] = process.argv.slice(2);
const seats = Number(players);
const only = chosen ? chosen.split(",") : [];
const cells: Uint8Array[] = [];

function silhouette(id: string, W: number, H: number): Uint8Array {
  const a = arenaOf({ arena: id });
  const b = new Brush();
  b.begin();
  b.home().rect(-900, -900, 3400, 2800, 0xd8d2c4);
  envAt(a, null, 60, clocked(a) ? 60 : 0).solids.forEach((s, i) => b.rect(s.x, s.y, s.w, Math.max(s.h, 14), a.fragile?.includes(i) ? 0xb0523c : s.bounce ? 0x4a6fc0 : s.slide ? 0x6b5a3a : 0x14120f));
  for (const s of a.spawns.slice(0, seats)) b.disc(s.x, s.y - 40, 13, 0xd96542);
  const r = new Raster(W, H, 2);
  r.paint(b, { x: 800, y: 450, z: W / 1800 }, 0xd8d2c4);
  return r.pixels(0, 0);
}

/** Le terrain tel qu'on le voit en jeu, une seconde après le départ. */
function scene(id: string, W: number, H: number): Uint8Array {
  const a = arenaOf({ arena: id });
  const w = createWorld(Array.from({ length: seats }, (_, k) => ({ id: `p${k}`, name: "", color: [0xd96542, 0xa58cd8, 0xe8b04a, 0xe0607e, 0x7fa8e0, 0xf0ece4][k]! })), { mode: "ffa", lives: 1, roundSec: 60, items: true, events: "aucun", arena: id }, 7);
  const bodies = w.fighters.map(() => new Body());
  for (let t = 0; t < 60; t++) {
    stepWorld(w, w.fighters.map(() => 0));
    const { solids } = envAt(a, null, w.tick, w.wheel, w.cracks);
    w.fighters.forEach((f, k) => bodies[k]!.update({ ...f, local: false }, 1000 / 60, { edge: 0, gap: 0, outcome: 0, solids }));
  }
  const b = new Brush();
  b.begin();
  const frame = frameFor(a);
  backdrop(b, a, frame, w.tick);
  stage(b, a, envAt(a, null, w.tick, w.wheel, w.cracks), w.tick, null, w.cracks);
  for (const it of w.items) drawLoose(b, { ...it, sub: 0, by: 0, age: 99, rest: 0 }, it.x, it.y, 0);
  w.fighters.forEach((f, k) => drawStickman(b, { ...f, local: false }, bodies[k]!, bright(f.color), 0));
  foreground(b, a, w.tick);
  const r = new Raster(W, H, 2);
  r.paint(b, { x: frame.x, y: frame.y, z: Math.min(W / 1660, H / 930) * frame.zoom }, toneFor(a).sky);
  return r.pixels(0.55, 0.02);
}

if (mode === "silhouettes") {
  const [W, H] = [400, 226];
  for (const id of only.length ? only : FAMILY_IDS) for (let k = 0; k < Number(count || 6); k++) cells.push(silhouette(terrainId(id, FAMILIES[id]!.places[0]!, Number(from) + k, seats), W, H));
  writeFileSync(out, sheet(cells, W, H, 6));
} else {
  const W = Number(process.env.LARGEUR ?? 640);
  const H = Math.round(W * 0.5375);
  let dice = Number(from) * 7919 + 3;
  const random = (n: number) => (dice = (dice * 48271) % 2147483647) % n;
  const all = new Drawing(random, seats);
  const [part, parts] = share.split("/").map(Number) as [number, number];
  const some = only.map((f) => new Drawing(random, seats, f));
  for (let k = 0; k < Number(count || 24); k++) {
    const id = (some.length ? some[k % some.length]! : all).take();
    if (Math.floor(k / 4) % parts !== part) continue;
    console.log(k + 1, id);
    cells.push(scene(id, W, H));
  }
  writeFileSync(out, sheet(cells, W, H, 4));
}
