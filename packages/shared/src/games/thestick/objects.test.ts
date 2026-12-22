import { describe, expect, it } from "vitest";
import { Btn } from "../../binary.js";
import "./flat-ground.js";
import { Item, Proj } from "./items.js";
import { BrClient, BrHost, TICK_MS } from "./net.js";
import { loosen } from "./sim.js";

/*
 * Ce que l'écran montre des objets, image par image, avec un vrai serveur, de vrais clients et un lien
 * simulé. Les états arrivent trente fois par seconde : aucun objet ne doit en garder la cadence.
 */

interface Frame {
  t: number;
  x: number;
  y: number;
  kind: number;
}

/** Joue `ticks` pas ; `act` agit sur le serveur ou rend les touches du joueur 0 ; `see` reçoit chaque image. */
function film(rtt: number, jitter: number, hz: number, ticks: number, watcher: 0 | 1, act: (k: number, host: BrHost) => number, see: (t: number, c: BrClient, k: number) => void): void {
  let rnd = 91;
  const random = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const ids = ["a", "b"];
  const host = new BrHost(ids.map((id, color) => ({ id, name: id, color })), { mode: "ffa", lives: 9, roundSec: 600, items: true, events: "aucun", arena: "banc" }, 3);
  const clients = [new BrClient(0, "banc"), new BrClient(1, "banc")];
  const wires = [0, 1, 2, 3].map(() => ({ list: [] as { at: number; run: () => void }[], last: 0 }));
  let now = 0;
  const post = (k: number, run: () => void) => {
    const q = wires[k]!;
    q.last = Math.max(q.last, now + rtt / 2 + (random() * 2 - 1) * jitter);
    q.list.push({ at: q.last, run });
  };
  let frame = 0;
  for (let k = 0; k < ticks; k++) {
    now += TICK_MS;
    for (const q of wires) while (q.list[0] && q.list[0].at <= now) q.list.shift()!.run();
    host.world.nextItemTick = 1e9;
    Object.assign(host.world.fighters[1]!, { x: 1500, y: 300, vy: 0, inv: 50 });
    const keys = act(k, host);
    clients.forEach((c, i) => {
      const bytes = c.tickInput(i ? 0 : keys, now);
      post(i, () => host.input(ids[i]!, bytes));
    });
    host.step();
    if (host.hasFreshSnapshot)
      clients.forEach((c, i) => {
        const bytes = host.snapshotFor(ids[i]!)!;
        post(2 + i, () => c.onSnapshot(bytes, now));
      });
    for (; (frame * 1000) / hz < now + TICK_MS; frame++) {
      const t = (frame * 1000) / hz;
      if (t < now) continue;
      clients[watcher]!.decay(1000 / hz);
      see(t, clients[watcher]!, k);
    }
  }
}

/** Images figées, plus fort retour en arrière et pire changement de vitesse d'une image à l'autre (px/s). */
function smooth(list: Frame[], hz: number, by: (f: Frame) => number): { frozen: number; back: number; jolt: number } {
  let [frozen, back, jolt] = [0, 0, 0];
  for (let k = 2; k < list.length; k++) {
    const a = by(list[k - 1]!) - by(list[k - 2]!);
    const b = by(list[k]!) - by(list[k - 1]!);
    if (Math.abs(b) < 0.02) frozen++;
    back = Math.max(back, -b);
    jolt = Math.max(jolt, Math.abs(b - a) * hz);
  }
  return { frozen, back, jolt };
}

const LINKS = [[0, 0, 60], [0, 0, 144], [60, 10, 60], [60, 10, 144], [300, 20, 60], [300, 20, 144]] as const;

describe("les objets glissent à la cadence de l'écran", () => {
  it.each(LINKS)("une arme tombe sans palier ni à-coup : aller-retour %i ms, gigue %i, écran à %i Hz", (rtt, jitter, hz) => {
    const falls: Frame[][] = [];
    let id = 0;
    film(rtt, jitter, hz, 60 * 9, 1, (k, host) => {
      if (k > 150 && k % 100 === 0) host.world.items = [loosen(1 + ((k / 100) % 14), 800, 470, { id: host.world.nextId++, life: 800 })];
      return 0;
    }, (t, c, k) => {
      const it = c.render(t)?.items[0];
      if (!it || k < 160) return;
      if (it.id !== id) falls.push([]);
      id = it.id;
      falls.at(-1)!.push({ t, x: it.x, y: it.y, kind: it.kind });
    });
    expect(falls.length).toBeGreaterThan(3);
    for (const fall of falls) {
      // Il apparaît à son vrai point de départ, même loin du serveur.
      expect(fall[0]!.y).toBeLessThan(478);
      const down = fall.slice(0, fall.findIndex((f) => f.y > 660));
      const q = smooth(down, hz, (f) => f.y);
      expect(q.frozen).toBe(0);
      expect(q.back).toBe(0);
      expect(q.jolt).toBeLessThan(135);
      // Puis un petit rebond, et plus rien ne bouge.
      if (fall === falls.at(-1)) continue;
      const rest = fall.slice(-10);
      expect(Math.max(...rest.map((f) => f.y)) - Math.min(...rest.map((f) => f.y))).toBeLessThan(0.8);
    }
  });

  it.each(LINKS)("un lancer, une banane et une bombe volent droit chez les deux joueurs : %i ms, gigue %i, %i Hz", (rtt, jitter, hz) => {
    for (const watcher of [0, 1] as const)
      for (const kind of [Item.Poele, Item.Banane, Item.Bombe]) {
        const path: Frame[] = [];
        let pressed = -1;
        let away = -1;
        film(rtt, jitter, hz, 280, watcher, (k, host) => {
          if (k === 120) Object.assign(host.world.fighters[0]!, { x: 600, y: 690, vx: 0, vy: 0, face: 1, item: kind, uses: 1 });
          return k === 200 ? Btn.Use : 0;
        }, (t, c, k) => {
          const it = c.render(t)?.items.find((i) => (i.kind >= 100 && i.kind !== 100 + Proj.Pelure && i.kind !== 100 + Proj.Collee) || (i.kind < 100 && i.by > 0));
          if (k === 200 && pressed < 0) pressed = t;
          if (!it) return;
          if (away < 0) away = t;
          path.push({ t, x: it.x, y: it.y, kind: it.kind });
        });
        expect(path.length).toBeGreaterThan(8);
        // Une arme lancée tournoie, puis rebondit : on juge son vol, jusqu'au premier choc.
        const wall = path.findIndex((f) => f.x > 1040);
        if (kind === Item.Poele) path.length = Math.min(wall < 0 ? path.length : wall, Math.round(hz * 0.16));
        // Une bombe colle au sol le temps qu'arrive son explosion.
        const flight = path.filter((f, k) => k === 0 || f.x - path[k - 1]!.x > 0.02 || kind !== Item.Bombe);
        // Au contact, il s'arrête net au bon endroit : les dernières images ne comptent pas.
        const q = smooth(flight.slice(0, -4), hz, (f) => f.x);
        expect(q.frozen).toBe(0);
        expect(q.back).toBe(0);
        expect(q.jolt).toBeLessThan(200);
        // Chez celui qui lance, l'objet est en l'air à l'image suivante, quel que soit son réseau.
        if (watcher === 0) expect(away - pressed).toBeLessThanOrEqual(1000 / hz + 0.01);
      }
  });

  it.each([[0, 0], [300, 20]])("un objet ramassé est en main à l'image suivante, et un seul exemplaire existe : %i ms, gigue %i", (rtt, jitter) => {
    let pressed = -1;
    let held = -1;
    let twice = 0;
    let lost = 0;
    film(rtt, jitter, 60, 260, 0, (k, host) => {
      if (k === 100) host.world.items = [loosen(Item.Epee, 800, 680, { id: 70, life: 800 })];
      if (k === 100) Object.assign(host.world.fighters[0]!, { x: 800, y: 690, vx: 0, vy: 0 });
      return k === 200 ? Btn.Use : 0;
    }, (t, c, k) => {
      const rs = c.render(t);
      if (!rs || k < 160) return;
      if (k === 200 && pressed < 0) pressed = t;
      const hand = rs.fighters[0]!.item === Item.Epee;
      if (hand && held < 0) held = t;
      if (hand && rs.items.length) twice++;
      if (!hand && !rs.items.length) lost++;
    });
    expect(held - pressed).toBeLessThanOrEqual(17);
    expect(twice).toBe(0);
    expect(lost).toBe(0);
  });

  it("mon bonhomme avance à chaque image d'un écran à 144 Hz", () => {
    const xs: Frame[] = [];
    film(60, 10, 144, 200, 0, (k, host) => {
      if (k === 100) Object.assign(host.world.fighters[0]!, { x: 600, y: 690, vx: 0, vy: 0 });
      return k > 140 ? Btn.Right : 0;
    }, (t, c, k) => {
      const f = c.render(t)?.fighters[0];
      if (f && k > 160 && f.x < 1040) xs.push({ t, x: f.x, y: f.y, kind: 0 });
    });
    const q = smooth(xs, 144, (f) => f.x);
    expect(q.frozen).toBe(0);
    expect(q.back).toBe(0);
    expect(q.jolt).toBeLessThan(40);
  });
});

describe("un coup se voit tout de suite", () => {
  it.each([[0, 0], [60, 10], [150, 15], [300, 20]])("chaque coup montré est compté, une seule fois, et l'autre réagit à l'image même : %i ms, gigue %i", (rtt, jitter) => {
    let shown = 0;
    let real = 0;
    let numb = 0;
    film(rtt, jitter, 60, 60 * 30, 0, (k, host) => {
      const [a, b] = host.world.fighters;
      if (k % 90 === 0) {
        Object.assign(a!, { x: 700, y: 690, vx: 0, vy: 0, act: 0, actT: 0, face: 1, stop: 0, ground: true });
        b!.dmg = 0;
      }
      if (k > 90) Object.assign(b!, { inv: 0 }, k % 90 < 58 ? { x: 750, y: 690, vx: 0, vy: 0, act: 0, stop: 0, ground: true } : {});
      return k > 180 && k % 90 >= 56 && k % 90 < 60 ? Btn.Attack : 0;
    }, (t, c, k) => {
      const rs = c.render(t);
      if (!rs || k < 180) return;
      for (const e of c.events.splice(0)) if (e.e === "hit" && e.a === 0) real++;
      if (!c.touches.length) return;
      shown += c.touches.length;
      c.touches.length = 0;
      if (c.render(t)!.fighters[1]!.stop === 0) numb++;
    });
    expect(shown).toBe(18);
    expect(real).toBeGreaterThanOrEqual(17); // le dernier peut être encore en route
    expect(real).toBeLessThanOrEqual(18);
    expect(numb).toBe(0);
  });
});
