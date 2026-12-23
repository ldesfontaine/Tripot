/*
 * La chute d'une arme, telle qu'elle s'affiche : hauteur à chaque image, de l'apparition au repos, avec un
 * vrai serveur de match, un vrai client et un lien simulé. Relève aussi mon propre bonhomme en course.
 * Usage : pnpm objets:stick, ou tsx scripts/chute-stick.ts [courbe.json]
 */
import { writeFileSync } from "node:fs";
import { BrClient, BrHost, Btn, Item, TICK_MS, loosen } from "../packages/shared/src/index.ts";

interface Fall {
  /** Hauteur affichée à chaque image, et instant (ms depuis l'apparition). */
  t: number[];
  y: number[];
}

/** Images figées (%), retours en arrière (px), à-coup : plus gros changement de vitesse d'une image à l'autre (px/s). */
function judge(f: Fall, hz: number): { frozen: number; back: number; jolt: number; gap: number } {
  let [frozen, back, jolt, gap, seen] = [0, 0, 0, 0, 0];
  const floor = f.y.at(-1)!;
  for (let k = 2; k < f.y.length; k++) {
    // On juge la chute elle-même : le rebond, lui, change de vitesse pour de bon.
    if (f.y[k]! > floor - 12) break;
    const a = f.y[k - 1]! - f.y[k - 2]!;
    const b = f.y[k]! - f.y[k - 1]!;
    seen++;
    if (Math.abs(b) < 0.02) frozen++;
    back = Math.max(back, -b);
    gap = Math.max(gap, b);
    jolt = Math.max(jolt, Math.abs(b - a) * hz);
  }
  return { frozen: (100 * frozen) / Math.max(1, seen), back, jolt, gap };
}

function run(rtt: number, jitter: number, hz: number): { falls: Fall[]; run: number } {
  let rnd = 91;
  const random = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const host = new BrHost([{ id: "a", name: "a", color: 0 }, { id: "b", name: "b", color: 1 }], { mode: "ffa", lives: 9, roundSec: 600, items: true, events: "aucun", arena: "usine" }, 3);
  const c = new BrClient(0, "usine");
  const wires = [0, 1].map(() => ({ list: [] as { at: number; run: () => void }[], last: 0 }));
  let now = 0;
  const post = (k: number, fn: () => void) => {
    const q = wires[k]!;
    q.last = Math.max(q.last, now + rtt / 2 + (random() * 2 - 1) * jitter);
    q.list.push({ at: q.last, run: fn });
  };
  const falls: Fall[] = [];
  let open = null as { id: number; from: number; fall: Fall } | null;
  let frame = 0;
  let lastX = NaN;
  let [still, moving] = [0, 0];
  const [A, B] = host.world.fighters;
  for (let k = 0; k < 60 * 30; k++) {
    now += TICK_MS;
    for (const q of wires) while (q.list[0] && q.list[0].at <= now) q.list.shift()!.run();
    Object.assign(B!, { x: 1500, y: 300, vy: 0, inv: 50 });
    host.world.nextItemTick = 1e9;
    if (k > 150 && k % 150 === 0) host.world.items = [loosen(1 + ((k / 150) % 14), 620, 480, { id: host.world.nextId++, life: 800 })];
    else if (k <= 150) host.world.items = [];
    // Je cours dans les deux sens, loin des objets.
    if (k === 140) Object.assign(A!, { x: 900, y: 700, vx: 0, item: Item.None });
    const keys = k < 150 ? 0 : k % 80 < 40 ? Btn.Right : Btn.Left;
    const bytes = c.tickInput(keys, now);
    post(0, () => host.input("a", bytes));
    host.step();
    if (host.hasFreshSnapshot) {
      const snap = host.snapshotFor("a")!;
      post(1, () => c.onSnapshot(snap, now));
    }
    while ((frame * 1000) / hz < now + TICK_MS) {
      const t = (frame++ * 1000) / hz;
      if (t < now) continue;
      c.decay(1000 / hz);
      const rs = c.render(t);
      if (!rs || k < 160) continue;
      const it = rs.items.find((i) => i.kind < 100);
      if (it && open?.id !== it.id) falls.push((open = { id: it.id, from: t, fall: { t: [], y: [] } }).fall);
      if (it && open) (open.fall.t.push(t - open.from), open.fall.y.push(it.y));
      const me = rs.fighters[0]!;
      if (Math.abs(me.vx) > 400) {
        moving++;
        if (Math.abs(me.x - lastX) < 0.3) still++;
      }
      lastX = me.x;
    }
  }
  return { falls, run: (100 * still) / Math.max(1, moving) };
}

const f = (n: number, d = 0) => n.toFixed(d).replace(".", ",");
const curves: Record<string, Fall> = {};
console.log("| Aller-retour | Écran | Images figées pendant la chute | Plus grand bond entre deux images | Retour en arrière | Pire à-coup de vitesse | Ma course : images figées |\n|---|---|---:|---:|---:|---:|---:|");
for (const [rtt, jitter] of [[0, 0], [60, 10], [300, 20]] as const)
  for (const hz of [60, 144]) {
    const r = run(rtt, jitter, hz);
    const q = r.falls.slice(0, -1).map((x) => judge(x, hz));
    const max = (k: "back" | "jolt" | "gap") => Math.max(...q.map((x) => x[k]));
    curves[`${rtt} ms, ${hz} Hz`] = r.falls[1]!;
    console.log(`| ${rtt} ms | ${hz} Hz | ${f(q.reduce((a, x) => a + x.frozen, 0) / q.length)} % | ${f(max("gap"), 1)} px | ${f(max("back"), 1)} px | ${f(max("jolt"))} px/s | ${f(r.run)} % |`);
  }
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(curves));
