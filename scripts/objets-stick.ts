/*
 * Fluidité des objets de TheStick, telle qu'un joueur la voit : un vrai serveur de match et deux vrais
 * clients reliés par un lien simulé. On regarde, image par image, un objet lancé (son avancée est-elle
 * régulière ?) et le temps entre la touche et ce qui change à l'écran.
 * Usage : pnpm objets:stick
 */
import { Act, BrClient, BrHost, Btn, Item, TICK_MS, loosen } from "../packages/shared/src/index.ts";

interface Out {
  /** Images où un objet en vol n'a pas bougé alors qu'il aurait dû (%). */
  frozen: number;
  /** Écart moyen entre deux avancées successives, rapporté à l'avancée (0 : parfaitement régulier). */
  uneven: number;
  /** Temps entre la touche et l'objet en l'air, puis l'objet en main (ms). */
  toss: number;
  grab: number;
}

function run(rtt: number, jitter: number, hz: number, mine: boolean): Out {
  let rnd = 77;
  const random = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const host = new BrHost([{ id: "a", name: "a", color: 0 }, { id: "b", name: "b", color: 1 }], { mode: "ffa", lives: 9, roundSec: 600, items: false, events: "aucun", arena: "usine" }, 3);
  const c = new BrClient(mine ? 0 : 1, "usine");
  const thrower = mine ? c : new BrClient(0, "usine");
  const all = mine ? [c] : [c, thrower];
  const queues = new Map<string, { list: { at: number; run: () => void }[]; last: number }>();
  let now = 0;
  const post = (key: string, far: boolean, fn: () => void) => {
    const q = queues.get(key) ?? { list: [], last: 0 };
    queues.set(key, q);
    const at = Math.max(q.last, now + (far ? rtt / 2 + (random() * 2 - 1) * jitter : 8));
    q.last = at;
    q.list.push({ at, run: fn });
  };
  const steps: number[] = [];
  let frozen = 0;
  let seen = 0;
  const toss: number[] = [];
  const grab: number[] = [];
  let pressed = -1;
  let want = -1;
  let last: { id: number; x: number; y: number; step: number } | null = null;
  let frame = 0;
  const [A, B] = host.world.fighters;
  for (let k = 0; k < 60 * 40; k++) {
    now += TICK_MS;
    for (const q of queues.values()) while (q.list[0] && q.list[0].at <= now) q.list.shift()!.run();
    // Toutes les deux secondes : un objet tombe à ses pieds, il le ramasse, puis le lance une seconde plus tard.
    const beat = k % 120;
    Object.assign(B!, { x: 1500, y: 300, vy: 0, inv: 50 });
    if (k > 150 && beat === 0) {
      Object.assign(A!, { x: 420, y: 700, vx: 0, vy: 0, ground: true, act: Act.Free, item: Item.None, uses: 0, face: 1 });
      host.world.items = [loosen(Item.Poele, 420, 690, { id: host.world.nextId++, life: 600 })];
    }
    let keys = 0;
    if (k > 150 && beat === 60) (keys = Btn.Use), (want = now);
    if (k > 150 && beat === 90) (keys = Btn.Use), (pressed = now);
    for (const p of all) {
      const bytes = p.tickInput(p === thrower ? keys : 0, now);
      post(p === thrower ? "upA" : "upB", p === c, () => host.input(p === thrower ? "a" : "b", bytes));
    }
    host.step();
    if (host.hasFreshSnapshot) for (const p of all) {
      const bytes = host.snapshotFor(p === thrower ? "a" : "b")!;
      post(p === thrower ? "downA" : "downB", p === c, () => p.onSnapshot(bytes, now));
    }
    // Images entre ce tick et le suivant, à la cadence de l'écran.
    while ((frame * 1000) / hz < now + TICK_MS) {
      const t = (frame++ * 1000) / hz;
      if (t < now) continue;
      const rs = c.render(t);
      if (!rs || k < 150) continue;
      if (mine && want >= 0 && rs.fighters[0]!.item) (grab.push(t - want), (want = -1));
      const p = rs.items.find((i) => i.by > 0 && i.age < 18);
      if (mine && pressed >= 0 && p) (toss.push(t - pressed), (pressed = -1));
      if (!p) {
        last = null;
        continue;
      }
      if (last && last.id === p.id) {
        const step = Math.hypot(p.x - last.x, p.y - last.y);
        seen++;
        if (step < 0.4) frozen++;
        if (last.step >= 0) steps.push(Math.abs(step - last.step) / (620 / hz));
        last = { id: p.id, x: p.x, y: p.y, step };
      } else last = { id: p.id, x: p.x, y: p.y, step: -1 };
    }
    for (const p of all) p.decay(TICK_MS);
  }
  const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  return { frozen: (100 * frozen) / Math.max(1, seen), uneven: mean(steps), toss: mean(toss), grab: mean(grab) };
}

const f = (n: number, d = 0) => (Number.isNaN(n) ? "" : n.toFixed(d).replace(".", ","));
console.log("| Aller-retour | Écran | Qui lance | Images figées en vol | Irrégularité de l'avancée | Touche → objet en main | Touche → objet en l'air |\n|---|---|---|---:|---:|---:|---:|");
for (const [rtt, jitter] of [[25, 3], [150, 10], [300, 20]] as const)
  for (const hz of [60, 144])
    for (const mine of [true, false]) {
      const o = run(rtt, jitter, hz, mine);
      console.log(`| ${rtt} ms | ${hz} Hz | ${mine ? "moi" : "l'autre"} | ${f(o.frozen)} % | ${f(o.uneven, 2)} | ${mine ? `${f(o.grab)} ms` : ""} | ${mine ? `${f(o.toss)} ms` : ""} |`);
    }
