import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { LIT, fieldOf, mapDef, type Solid } from "@tripot/shared/theheist";

vi.stubGlobal("location", { search: "" });
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {} }));
const store = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
const { read } = await import("./salle.js");
const { litRadius } = await import("./cones.js");
const { covered, crownLamps, crowns, inRoom, newRoom } = await import("./plan.js");
const { lots } = await import("../furnish.js");
const { tile } = await import("../sight.js");

const DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../../public/models/salle");
const FILE = join(DIR, "casino.glb");
const open = (f: string): ReturnType<typeof read> => {
  const raw = readFileSync(f);
  return read(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
};
const { geo, parts } = open(FILE);
const hung = open(join(DIR, "lustre.glb"));
/** L'entrée, les ailes et le côté service. */
const around = open(join(DIR, "autour.glb"));
/** Les triangles du cran bas des deux modèles, repère des règles. */
const built = [{ geo, parts }, around].flatMap((m) => {
  const [p, q] = [m.geo.getAttribute("position"), m.geo.index!];
  return m.parts.flatMap((s) => Array.from({ length: s.bas }, (_, i): [number, number, number] => [p.getX(q.getX(s.de + i)), -p.getZ(q.getX(s.de + i)), p.getY(q.getX(s.de + i))]));
});
const at = geo.getAttribute("position");
const index = geo.index!;
const crown = geo.getAttribute("aCrown");
/** Un triangle au cran bas : trois sommets, repère des règles. */
const low = parts.flatMap((p) => Array.from({ length: p.bas / 3 }, (_, i) => p.de + i * 3));
const point = (i: number): [number, number, number] => [at.getX(i), -at.getZ(i), at.getY(i)];

describe("la grande salle du casino, d'un seul tenant", () => {
  it("se remplace par l'ancienne sur demande", () => {
    for (const id of ["casino", "rue", "metro"] as const) expect(newRoom(id), id).toBe(true);
    store.set("tripot.theheist.salle", "avant");
    for (const id of ["casino", "rue", "metro"] as const) expect(newRoom(id), id).toBe(false);
    store.clear();
  });

  for (const small of [true, false])
    it(`${small ? "petite" : "grande"} zone : chaque volume retiré de l'ancien décor est habillé, à sa place et à sa taille`, () => {
      const def = mapDef("casino", small);
      const gone = def.solids.filter((s) => covered(s));
      expect(gone.length).toBeGreaterThan(50);
      // Des sommets tout autour : chaque côté du volume, et son dessus, ont quelque chose à moins de 15 cm.
      const pts = built;
      const bins = new Map<string, [number, number, number][]>();
      for (const p of pts) {
        const k = `${Math.floor(p[0])};${Math.floor(p[1])}`;
        bins.get(k)?.push(p) ?? bins.set(k, [p]);
      }
      const around = (s: Solid): [number, number, number][] => {
        const out: [number, number, number][] = [];
        for (let x = Math.floor(s.x - s.hw - 0.3); x <= s.x + s.hw + 0.3; x++) for (let y = Math.floor(s.y - s.hd - 0.3); y <= s.y + s.hd + 0.3; y++) out.push(...(bins.get(`${x};${y}`) ?? []));
        return out.filter((p) => Math.abs(p[0] - s.x) < s.hw + 0.3 && Math.abs(p[1] - s.y) < s.hd + 0.3 && p[2] > s.z0 - 0.15 && p[2] < s.z1 + 0.2);
      };
      for (const s of gone) {
        // La colonne du milieu et l'escalier ne remplissent pas leur boîte ; leurs quatre côtés, si.
        const near = around(s);
        const say = `${s.look} en ${s.x.toFixed(1)} ; ${s.y.toFixed(1)}`;
        const reach = (f: (p: [number, number, number]) => number, side: number): void => expect(near.some((p) => Math.abs(f(p) - side) < 0.16), say).toBe(true);
        reach((p) => p[0], s.x - s.hw), reach((p) => p[0], s.x + s.hw), reach((p) => p[1], s.y - s.hd), reach((p) => p[1], s.y + s.hd), reach((p) => p[2], s.z1);
      }
    });

  it("ne laisse aucun meuble en double : ce qu'elle porte n'est plus posé par le mobilier", () => {
    for (const small of [true, false]) for (const l of lots(mapDef("casino", small))) if (["colonne", "tapis"].includes(l.look ?? "") || l.model === "lustre") for (const p of l.pieces) expect(inRoom(p.x, p.y), l.model).toBe(false);
  });

  it("rien n'arrête personne sans le montrer : aucune forme pleine hors des volumes des règles, à hauteur d'homme", () => {
    const def = mapDef("casino", false);
    const solids = def.solids.filter((s) => s.z0 < 1.9);
    // Les feuilles débordent de leur bac : on passe au travers, comme au travers d'une plante.
    const plants = solids.filter((s) => s.look === "bac" || s.look === "jardiniere");
    const free = (p: [number, number, number]): boolean => !solids.some((s) => Math.abs(p[0] - s.x) < s.hw + 0.17 && Math.abs(p[1] - s.y) < s.hd + 0.17 && p[2] < s.z1 + 0.75) && !plants.some((s) => p[2] > s.z1 - 0.1 && Math.abs(p[0] - s.x) < s.hw + 0.6 && Math.abs(p[1] - s.y) < s.hd + 0.6);
    const out = new Map<string, number>();
    let all = 0;
    for (const p of built) {
      if (p[2] < 0.25 || p[2] > 1.9) continue;
      all++;
      if (free(p)) out.set(`${Math.floor(p[0])} ; ${Math.floor(p[1])}`, (out.get(`${Math.floor(p[0])} ; ${Math.floor(p[1])}`) ?? 0) + 1);
    }
    expect(all).toBeGreaterThan(10_000);
    expect([...out]).toEqual([]);
  });

  it("la lumière cuite reste là où personne ne se tient : au-dessus de 2,2 m", () => {
    let lit = 0;
    let lowest = Infinity;
    for (let i = 0; i < at.count; i++) if (crown.getX(i) + crown.getY(i) + crown.getZ(i) > 0) lit++, (lowest = Math.min(lowest, at.getY(i)));
    expect(lit).toBeGreaterThan(20_000);
    expect(lowest).toBeGreaterThan(2.19);
  });

  it("géométrie saine : rien hors du casino, des normales franches, des triangles qui en sont, une feuille connue", () => {
    const [nor, sheet, uv, ink] = ["normal", "aSheet", "aUv", "aInk"].map((k) => geo.getAttribute(k)!);
    for (let i = 0; i < at.count; i++) {
      const [x, y, z] = point(i);
      if (!(x > 0 && x < 46 && y > 0 && y < 40 && z > -0.01 && z < 7.25)) throw new Error(`sommet ${i} en ${x} ; ${y} ; ${z}`);
      const l = Math.hypot(nor!.getX(i), nor!.getY(i), nor!.getZ(i));
      if (Math.abs(l - 1) > 0.03) throw new Error(`normale ${i} : ${l}`);
      if (sheet!.getX(i) > 11 || uv!.getX(i) > 32 || uv!.getY(i) > 32 || ink!.getW(i) > 1) throw new Error(`matière ${i}`);
    }
    expect(Math.max(...parts.map((p) => p.de + p.tout))).toBe(index.count);
    for (const p of parts) expect(p.bas % 3 === 0 && p.bas <= p.tout).toBe(true);
    let flat = 0;
    for (let t = 0; t < index.count; t += 3) if (new Set([index.getX(t), index.getX(t + 1), index.getX(t + 2)]).size < 3) flat++;
    expect(flat / (index.count / 3)).toBeLessThan(0.002);
  });

  it("le cône de poussière d'une lampe s'arrête où les règles cessent de vous voir", () => {
    const def = mapDef("casino", true);
    const field = fieldOf(def);
    for (const [i, l] of def.lamps.entries()) {
      const r = litRadius(l);
      if (r < 0.4 || !inRoom(l.x, l.y)) continue;
      // Dans l'axe, on se voit ; juste après le bord, cette lampe seule n'y suffit plus.
      expect(l.power * (1 - ((l.z - 1.2) ** 2 + (r - 0.05) ** 2) / l.r ** 2) ** 2, `lampe ${i}`).toBeGreaterThan(LIT);
      expect(l.power * (1 - ((l.z - 1.2) ** 2 + (r + 0.05) ** 2) / l.r ** 2) ** 2, `lampe ${i}`).toBeLessThan(LIT);
      const ways = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
      const far = ways.map(([x, y]) => field.lampAt(i, l.x + x * (r + 0.6), l.y + y * (r + 0.6), 1.2));
      expect(Math.min(...far), `lampe ${i}`).toBeLessThan(LIT);
    }
  });

  it("les lustres sont une pièce à part : rien n'en reste dans la salle, que leur câble et leur rosace", () => {
    const [x, y, z, k] = crowns("casino")[0]!;
    let near = 0;
    for (let i = 0; i < at.count; i++) {
      const p = point(i);
      // Le câble est dans l'axe ; les couronnes, elles, vont jusqu'à 80 cm.
      if (Math.hypot(p[0] - x, p[1] - y) < 0.9 * k && Math.hypot(p[0] - x, p[1] - y) > 0.25 && p[2] > z - 0.1 && p[2] < z + 1.2 * k) near++;
    }
    expect(near).toBe(0);
    const own = hung.geo.getAttribute("position");
    const high = Array.from({ length: own.count }, (_, i) => own.getY(i));
    // Origine à sa pointe, un mètre quarante de haut : posé à terre, il ne s'enfonce pas.
    expect(Math.min(...high)).toBeGreaterThan(-0.13);
    expect(Math.max(...high)).toBeLessThan(1.4);
  });

  it("le grand lustre par terre n'emporte que sa lumière : près de lui presque tout, au bout de la salle presque rien", () => {
    const sheet = geo.getAttribute("aSheet");
    const [x, y] = crowns("casino")[0]!;
    const mean = (f: (d: number) => boolean): number => {
      let [sum, n] = [0, 0];
      for (let i = 0; i < at.count; i++) {
        const p = point(i);
        if (crown.getX(i) > 0.05 && f(Math.hypot(p[0] - x, p[1] - y, p[2] - 5.5))) (sum += sheet.getY(i) / 15), n++;
      }
      expect(n).toBeGreaterThan(100);
      return sum / n;
    };
    expect(mean((d) => d < 2.2)).toBeGreaterThan(0.6);
    expect(mean((d) => d > 12)).toBeLessThan(0.3);
  });

  it("les cinq autres dépendent du secteur de la salle, pas de la lampe qui tombe seule", () => {
    const def = mapDef("casino", false);
    const all = crownLamps(def);
    expect(all).toContain(0);
    expect(all.length).toBeGreaterThanOrEqual(5);
    for (const i of all) expect(def.lamps[i]!.mains && def.lamps[i]!.zone === def.lamps[0]!.zone && def.lamps[i]!.place === undefined).toBe(true);
    expect(crownLamps(mapDef("metro", false))).toEqual([]);
  });

  it("tient dans son budget, lustres compris", () => {
    const six = crowns("casino").length;
    const all = parts.reduce((n, p) => n + p.tout / 3, 0) + (six * hung.parts[0]!.tout) / 3;
    expect(low.length + (six * hung.parts[0]!.bas) / 3).toBeLessThan(115_000);
    expect(all).toBeLessThan(155_000);
    expect(statSync(FILE).size).toBeLessThan(6_600_000);
  });
  it("le reste du rez-de-chaussée tient dans le sien : ni lumière cuite, ni sommet au-delà du milieu des murs", () => {
    // Percé dans les deux zones, même là où un rideau ferme.
    const gaps = [false, true].flatMap((small) => mapDef("casino", small).entries);
    const [p, lamp, sheet] = [around.geo.getAttribute("position"), around.geo.getAttribute("aCrown"), around.geo.getAttribute("aSheet")];
    for (let i = 0; i < p.count; i++) {
      if (lamp.getX(i) + lamp.getY(i) + lamp.getZ(i) > 0 || sheet.getX(i) > 11) throw new Error(`sommet ${i}`);
      // Une entrée traverse tout le mur : son embrasure et son seuil aussi.
      const [x, y] = [p.getX(i), -p.getZ(i)];
      const sill = x > -0.01 && x < 46.01 && y > -0.01 && y < 40.01 && gaps.some((g) => Math.abs(g.along === "x" ? x - g.x : y - g.y) < 0.81 && p.getY(i) < 2.31);
      if (!sill && (p.getX(i) < 0.25 || p.getX(i) > 45.75 || -p.getZ(i) < 0.25 || -p.getZ(i) > 39.75 || p.getY(i) < -0.01 || p.getY(i) > 5.9)) throw new Error(`sommet ${i} en ${p.getX(i)} ; ${-p.getZ(i)} ; ${p.getY(i)}`);
    }
    expect(around.parts.reduce((n, q) => n + q.bas / 3, 0)).toBeLessThan(62_000);
    expect(around.parts.reduce((n, q) => n + q.tout / 3, 0)).toBeLessThan(100_000);
    expect(statSync(join(DIR, "autour.glb")).size).toBeLessThan(4_500_000);
  });
  it("les carreaux rendent chaque triangle une fois, ceux du cran bas d'abord", () => {
    const { source, cells } = tile(geo.getAttribute("position") as never, geo.index!.array, parts, 4, 3.5);
    const keys = (a: ArrayLike<number>, from: number, n: number): string[] => Array.from({ length: n / 3 }, (_, i) => `${a[from + i * 3]};${a[from + i * 3 + 1]};${a[from + i * 3 + 2]}`);
    const was = parts.flatMap((p) => keys(geo.index!.array, p.de, p.tout));
    expect(cells.flatMap((c) => keys(source, c.from, c.n.at(-1)!)).sort()).toEqual(was.sort());
    const low = parts.flatMap((p) => keys(geo.index!.array, p.de, p.bas));
    expect(cells.flatMap((c) => keys(source, c.from, c.n.at(-2)!)).sort()).toEqual(low.sort());
    expect(cells.length).toBeLessThan(320);
  });
});
