/*
 * Un coup, image par image : de l'appui au bout du vol, tel que le calcule la simulation et tel que le
 * corps le montre. Sert à comparer deux réglages.
 *   tsx scripts/frappe.ts                 les mesures
 *   tsx scripts/frappe.ts planche.png     quatre coups dessinés, une image du jeu par case
 */
import { writeFileSync } from "node:fs";
import { Body, Pt } from "../apps/client/src/games/thestick/body.ts";
import { Brush } from "../apps/client/src/games/thestick/brush.ts";
import { bright, drawStickman, drawTrails } from "../apps/client/src/games/thestick/figures.ts";
import { stage, toneOf } from "../apps/client/src/games/thestick/flat.ts";
import { Effects } from "../apps/client/src/games/thestick/fx.ts";
import { Raster, sheet } from "./lib/raster.ts";
import { Act, Btn, HARD, HUGE, Item, createWorld, envAt, arenaOf, stepWorld, type World } from "../packages/shared/src/index.ts";
import "../packages/shared/src/games/thestick/flat-ground.ts";

interface Case { name: string; dmg: number; item: number; keys: number; gap: number }
const CASES: Case[] = [
  { name: "poing, 0 %", dmg: 0, item: 0, keys: Btn.Attack, gap: 46 },
  { name: "poing, 40 %", dmg: 40, item: 0, keys: Btn.Attack, gap: 46 },
  { name: "poing, 90 %", dmg: 90, item: 0, keys: Btn.Attack, gap: 46 },
  { name: "poing haut, 40 %", dmg: 40, item: 0, keys: Btn.Attack | Btn.Up, gap: 6 },
  { name: "épée, 0 %", dmg: 0, item: Item.Epee, keys: Btn.Attack, gap: 60 },
  { name: "épée, 60 %", dmg: 60, item: Item.Epee, keys: Btn.Attack, gap: 60 },
  { name: "épée, 160 %", dmg: 160, item: Item.Epee, keys: Btn.Attack, gap: 60 },
];
const out = process.argv[2];
const cells: Uint8Array[] = [];
const [W, H] = [250, 190];
/** Images montrées, comptées depuis le contact. */
const SHOWN = [-3, -1, 0, 1, 2, 4, 7, 11, 15, 17, 18, 20, 24, 30];
const f = (v: number, d = 0) => v.toFixed(d).replace(".", ",").padStart(7);
console.log("en images à 60 par seconde ; distances en px du monde");
console.log("coup                 contact  gel frappeur  gel victime  vitesse 1  à 6 im.  à 15 im.  dist. 6 im.  dist. 15  dist. 40  étourdi | tête au gel  buste au gel  tête à +4");
for (const c of CASES) {
  const w: World = createWorld([0, 1].map((k) => ({ id: `${k}`, name: "", color: 0 })), { mode: "ffa", lives: 9, roundSec: 600, items: false, events: "aucun", arena: "banc" }, 1);
  const [a, v] = w.fighters as [World["fighters"][0], World["fighters"][0]];
  Object.assign(a, { x: 700, y: 660 });
  Object.assign(v, { x: 700 + c.gap, y: 660 });
  const bodies = [new Body(), new Body()];
  const env = () => envAt(arenaOf(w), null, w.tick, w.wheel, w.cracks);
  const show = () => w.fighters.forEach((o, k) => bodies[k]!.update({ ...o, local: false }, 1000 / 60, { edge: 0, gap: 0, outcome: 0, solids: env().solids }));
  for (let t = 0; t < 90; t++) stepWorld(w, [0, 0]), show();
  Object.assign(a, { x: 700, vx: 0, face: 1, item: c.item, uses: 9, inv: 0 });
  Object.assign(v, { x: 700 + c.gap, vx: 0, face: -1, dmg: c.dmg, inv: 0 });
  for (let t = 0; t < 30; t++) stepWorld(w, [0, 0]), show();
  let contact = 0;
  const fx = new Effects();
  const reel: { t: number; pic: Uint8Array }[] = [];
  const due = c.item ? 12 : 5;
  const draw = (t: number) => {
    if (!SHOWN.includes(t - due)) return;
    const b = new Brush();
    b.begin();
    const cam = { x: 780, y: 610 };
    stage(b, arenaOf(w), env(), 0, null, []);
    w.fighters.forEach((o, k) => drawTrails(b, { ...o, local: false }, bodies[k]!, bright(k ? 0xa58cd8 : 0xd96542)));
    w.fighters.forEach((o, k) => drawStickman(b, { ...o, local: false }, bodies[k]!, bright(k ? 0xa58cd8 : 0xd96542), 0));
    fx.draw(b, 1000 / 60);
    const r = new Raster(W, H, 2);
    r.paint(b, { ...cam, z: 0.95 }, toneOf("usine").sky);
    reel.push({ t, pic: r.pixels(0.2, 0) });
  };
  for (let t = 1; t < 60 && !contact; t++) {
    const hit = stepWorld(w, [c.keys, 0]).find((e) => e.e === "hit");
    if (hit && hit.e === "hit") {
      contact = t;
      bodies[1]!.struck(Math.sign(v.vx) * Math.abs(v.vx), v.vy, Math.min(1, hit.kb / 1300), hit.y);
      const l = Math.hypot(v.vx, v.vy) || 1;
      fx.hit(hit.x, hit.y, v.vx / l, v.vy / l, hit.kb >= HUGE ? 2 : hit.kb >= HARD ? 1 : 0, bright(0xa58cd8));
    }
    show();
    if (out) draw(t);
  }
  const [x0, y0] = [v.x, v.y];
  const rest = { hx: bodies[1]!.x(Pt.Head), hy: bodies[1]!.y(Pt.Head), nx: bodies[1]!.x(Pt.Neck) };
  let [ga, gv] = [a.stop, v.stop];
  const speed: number[] = [];
  const dist: number[] = [];
  let [head, neck, late, stun, far] = [0, 0, 0, 0, 0];
  for (let t = 0; t < 90; t++) {
    const frozen = v.stop > 0;
    stepWorld(w, [0, 0]);
    show();
    if (out && t < 31) draw(contact + t + 1);
    const b = bodies[1]!;
    if (frozen) {
      head = Math.max(head, Math.hypot(b.x(Pt.Head) - rest.hx, b.y(Pt.Head) - rest.hy));
      neck = Math.max(neck, Math.abs(b.x(Pt.Neck) - rest.nx));
      continue;
    }
    speed.push(Math.hypot(v.vx, v.vy));
    dist.push(Math.hypot(v.x - x0, v.y - y0));
    if (speed.length === 4) late = Math.hypot(b.x(Pt.Head) - (v.x + rest.hx - x0), b.y(Pt.Head) - (v.y + rest.hy - y0));
    if (v.act === Act.Stun) stun++;
    far = Math.max(far, dist.at(-1)!);
  }
  if (out && [0, 2, 3, 5].includes(CASES.indexOf(c))) for (const k of SHOWN) cells.push((reel.find((r) => r.t === contact + k) ?? reel[0]!).pic);
  console.log(`${c.name.padEnd(20)} ${f(contact)} ${f(ga, 0).padStart(12)} ${f(gv).padStart(12)} ${f(speed[0]!).padStart(10)} ${f(speed[5]!)} ${f(speed[14]!).padStart(9)} ${f(dist[5]!).padStart(11)} ${f(dist[14]!).padStart(9)} ${f(dist[39]!).padStart(9)} ${f(stun).padStart(8)} | ${f(head, 1).padStart(10)} ${f(neck, 1).padStart(12)} ${f(late, 1).padStart(10)}`);
}
if (out) writeFileSync(out, sheet(cells, W, H, SHOWN.length));
