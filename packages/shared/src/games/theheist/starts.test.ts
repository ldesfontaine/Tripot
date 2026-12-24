import { expect, it } from "vitest";
import { MAP_IDS, leadOf, loadMap } from "./maps.js";
import { indoorsOf, outsideOf } from "./outside.js";
import { roomOf } from "./rooms.js";
import { RYTHME } from "./rythme.js";
import { Team } from "./body.js";
import { CLASSES } from "./classes.js";
import { createWorld, movingOf, startRound } from "./sim.js";

/** À part : d'autres tests retirent des volumes à la carte partagée. */
it("au départ, aucun voleur ne voit un vigile, sur aucun lieu : personne ne tombe à la première seconde", () => {
  for (const id of MAP_IDS)
    for (const small of [true, false]) {
      const { def, space } = loadMap(id, small);
      space.extra = movingOf(def, 0, new Uint8Array(def.gates.length));
      for (const t of def.thieves)
        for (const g of def.guards)
          for (const a of [1, 1.5])
            for (const b of [1, 1.5]) expect(space.sees(t.x, t.y, t.z + a, g.x, g.y, g.z + b), `${id}, ${small ? "petite" : "grande"} : ${t.x} ; ${t.y} et ${g.x} ; ${g.y}`).toBe(false);
    }
});
it("à chaque manche, les vigiles partent d'une autre pièce que l'objet, et y sont de 6 à 10 secondes avant le voleur le plus rapide", () => {
  const [least, most] = RYTHME.avance;
  for (const map of MAP_IDS)
    for (const n of [2, 3, 4, 6])
      for (let seed = 1; seed <= 6; seed++) {
        const w = createWorld(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { maxPlayers: 6, map, rounds: 3, roundSec: 180 }, seed);
        for (let r = 0; r < 3; r++) {
          if (r) startRound(w, r);
          const good = w.prizes.find((p) => !p.bare)!;
          for (const g of w.actors.filter((a) => a.team === Team.Guard)) {
            const where = `${map}, ${n} joueurs, graine ${seed}, manche ${r}, ${w.def.pool[good.at]!.sign}`;
            const post = w.def.guards.findIndex((s) => Math.hypot(s.x - g.body.x, s.y - g.body.y) < 0.1);
            expect(post, where).toBeGreaterThanOrEqual(0);
            expect(roomOf(map, g.body.x, g.body.y), where).not.toBe(roomOf(map, good.x, good.y));
            const lead = leadOf(w.def, w.nav, post, good.at);
            expect(lead, where).toBeGreaterThanOrEqual(least);
            expect(lead, where).toBeLessThanOrEqual(most);
          }
        }
      }
}, 60_000);
it("les voleurs partent dehors : huit à dix secondes de course jusqu'à la première porte, et l'on n'entre que dans un sens", () => {
  for (const map of MAP_IDS)
    for (const small of [true, false]) {
      const { def, nav } = loadMap(map, small);
      const where = `${map}, petite zone ${small}`;
      expect(def.entries.length, where).toBe(small ? 4 : 6);
      const outside = (p: { x: number; y: number }): boolean => p.x < 0 || p.y < 0 || p.x > def.w || p.y > def.d;
      for (const s of [...def.thieves, ...def.backs]) expect(outside(s), where).toBe(true);
      // Du dedans, aucun chemin ne mène dehors : ni vigile, ni butin.
      const inn = nav.reach(nav.at(def.guards[0]!.x, def.guards[0]!.y, def.guards[0]!.z));
      expect(nav.nodes.some((n, i) => inn[i] && outside(n)), where).toBe(false);
      const pace = Math.max(...CLASSES.filter((c) => c.team === Team.Thief).map((c) => c.run));
      const walk = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number => (nav.path(nav.at(a.x, a.y, a.z), nav.at(b.x, b.y, b.z)) ?? []).reduce((s, n, i, l) => (i ? s + Math.hypot(nav.nodes[n]!.x - nav.nodes[l[i - 1]!]!.x, nav.nodes[n]!.y - nav.nodes[l[i - 1]!]!.y) : 0), 0) / pace;
      const first = Math.min(...def.entries.flatMap((g) => def.thieves.map((t) => walk(t, { x: g.x - Math.cos(g.dir!), y: g.y - Math.sin(g.dir!), z: g.z0 }))));
      expect(first, where).toBeGreaterThan(7.5);
      expect(first, where).toBeLessThan(10);
      // Au pied du mur, la porte est à deux pas.
      for (const [i, b] of def.backs.entries()) expect(walk(b, { x: def.entries[i]!.x, y: def.entries[i]!.y, z: b.z }), where).toBeLessThan(1);
    }
});
it("le dehors reste dehors : rien n'y empiète sur le lieu, et chaque volume a un aspect qu'on sait dessiner", () => {
  const known = new Set(["immeuble", "trottoir", "fourgon", "voiture", "banc", "borne", "colis", "affiches"]);
  for (const map of MAP_IDS)
    for (const small of [true, false]) {
      const { def } = loadMap(map, small);
      const street = def.solids.filter((s) => outsideOf(def, s));
      expect(street.length, map).toBeGreaterThan(6);
      expect(street.filter((s) => !known.has(s.look)).map((s) => s.look), map).toEqual([]);
      const [x0, y0, x1, y1] = def.out;
      for (const s of street) expect(s.x - s.hw >= x0 && s.x + s.hw <= x1 && s.y - s.hd >= y0 && s.y + s.hd <= y1, `${map}, ${s.look} ${s.x} ; ${s.y}`).toBe(true);
      expect(indoorsOf(def).solids.length + street.length).toBe(def.solids.length);
    }
});
it("ce qui est posé sur la place ne gêne pas la course : du passage à chaque porte et à chaque coin, la ligne droite est libre", () => {
  for (const map of MAP_IDS) {
    const { def } = loadMap(map, false);
    const south = def.out[1] < 0;
    const wall = south ? 0 : def.d;
    const y = (d: number): number => (south ? wall - d : wall + d);
    const street = def.solids.filter((s) => outsideOf(def, s));
    const things = street.filter((s) => ["banc", "borne", "colis", "affiches"].includes(s.look ?? "") || (s.look === "fourgon" && Math.abs(s.y - wall) < 12));
    expect(things.length, map).toBeGreaterThan(3);
    // Le passage : le trou entre les deux maisons du pâté.
    const [left, right] = street.filter((s) => s.look === "immeuble" && Math.abs(Math.abs(s.y - wall) - 14) < 0.1 && s.hw > 3).sort((a, b) => a.x - b.x);
    const goals = [[-2, y(2)], [def.w + 2, y(2)], ...def.entries.filter((g) => Math.abs(g.y - wall) < 1).map((g) => [g.x, y(1)])] as [number, number][];
    for (const [gx, gy] of goals)
      for (const x of [left!.x + left!.hw + 0.5, right!.x - right!.hw - 0.5])
        for (let k = 0; k <= 1; k += 0.01) {
          const [px, py] = [x + (gx - x) * k, y(12) + (gy - y(12)) * k];
          const hit = things.find((s) => Math.abs(px - s.x) < s.hw + 0.35 && Math.abs(py - s.y) < s.hd + 0.35);
          expect(hit && `${map}, ${hit.look} ${hit.x} ; ${hit.y}, vers ${gx} ; ${gy}`).toBeUndefined();
        }
  }
});
