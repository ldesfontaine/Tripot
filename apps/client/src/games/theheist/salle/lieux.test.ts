import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { PLATFORM, indoorsOf, loadMap, mapDef, type Solid } from "@tripot/shared/theheist";
import { stopsOf } from "../../../../../../packages/shared/src/games/theheist/volumes.js";

vi.stubGlobal("location", { search: "" });
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {} }));
const store = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
const { read } = await import("./salle.js");
const { covered } = await import("./plan.js");

const MODELS = join(dirname(fileURLToPath(import.meta.url)), "../../../../public/models");
type P = [number, number, number];
interface Case {
  /** Morceaux du fichier : murs, toits, puis ce qu'une zone a en plus. */
  extra: (small: boolean) => boolean;
  atLeast: number;
  /** Ce qui dépasse sans rien arrêter : des feuilles hors de leur bac. */
  leafy: ReadonlySet<string>;
  box: P;
  parts: number;
  most: readonly [low: number, high: number, bytes: number];
}
const CASES: Record<"rue" | "metro", Case> = {
  rue: { extra: (small) => small, atLeast: 120, leafy: new Set(["bac", "jardiniere"]), box: [48, 34, 7], parts: 4, most: [45_000, 70_000, 3_200_000] },
  metro: { extra: (small) => !small, atLeast: 150, leafy: new Set(), box: [56, 33, 8.5], parts: 3, most: [30_000, 45_000, 2_500_000] },
};

describe.each(["rue", "metro"] as const)("%s, bâti d'un coup", (id) => {
  const c = CASES[id];
  const file = join(MODELS, id, `${id}.glb`);
  const raw = readFileSync(file);
  const { geo, parts } = read(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  const at = geo.getAttribute("position");
  const index = geo.index!;
  /** Les triangles du cran bas, repère des règles. */
  const built = (small: boolean): P[] =>
    parts.filter((_, i) => i < 2 || c.extra(small)).flatMap((p) => Array.from({ length: p.bas }, (_, i): P => [at.getX(index.getX(p.de + i)), -at.getZ(index.getX(p.de + i)), at.getY(index.getX(p.de + i))]));

  it.each([["grande", false], ["petite", true]] as const)("%s zone : chaque volume retiré de l'ancien décor a son habillage, à sa place", (_, small) => {
    const tris = built(small);
    const gone = indoorsOf(mapDef(id, small)).solids.filter((s) => covered(s, id) && !hidden(id, s));
    expect(gone.length).toBeGreaterThan(c.atLeast);
    for (const s of gone) {
      // Un grand mur se dessine en grands triangles : on compte ceux qui touchent le volume, pas seulement leurs sommets.
      let mine = 0;
      const [a, b] = [[s.x - s.hw - 0.35, s.y - s.hd - 0.35, s.z0 - 0.3], [s.x + s.hw + 0.35, s.y + s.hd + 0.35, s.z1 + 0.3]];
      for (let i = 0; i < tris.length && mine < 2; i += 3) if ([0, 1, 2].every((k) => Math.max(tris[i]![k]!, tris[i + 1]![k]!, tris[i + 2]![k]!) > a[k]! && Math.min(tris[i]![k]!, tris[i + 1]![k]!, tris[i + 2]![k]!) < b[k]!)) mine++;
      expect(mine, `${s.look} en ${s.x.toFixed(1)} ; ${s.y.toFixed(1)}`).toBeGreaterThan(1);
    }
  });

  it("rien n'arrête personne sans le montrer : aucune forme pleine hors des volumes des règles, à hauteur d'homme", () => {
    for (const small of [false, true]) {
      // Avec leurs tranches : un portillon arrête un tir de ses demi-battants aussi.
      const { solids: whole } = mapDef(id, small);
      const all = [...whole, ...stopsOf(whole).list];
      for (const floor of id === "metro" ? [0, PLATFORM, 5.1] : [0]) {
        const solids = all.filter((s) => s.z0 < floor + 1.9);
        const plants = solids.filter((s) => c.leafy.has(s.look));
        const free = (p: P): boolean => !solids.some((s: Solid) => Math.abs(p[0] - s.x) < s.hw + 0.17 && Math.abs(p[1] - s.y) < s.hd + 0.17 && p[2] < s.z1 + 0.75) && !plants.some((s) => p[2] > s.z1 - 0.05 && Math.hypot(p[0] - s.x, p[1] - s.y) < Math.hypot(s.hw, s.hd) + 0.6);
        // Sur la passerelle et ses abords seulement : ailleurs, personne n'a les pieds à cette hauteur.
        const stands = (p: P): boolean => floor < 2 || all.some((s) => Math.abs(s.z1 - floor) < 0.02 && Math.abs(p[0] - s.x) < s.hw + 1.5 && Math.abs(p[1] - s.y) < s.hd + 1.5);
        const out = new Set<string>();
        for (const p of built(small)) if (p[2] > floor + 0.25 && p[2] < floor + 1.9 && stands(p) && free(p)) out.add(`${Math.floor(p[0])} ; ${Math.floor(p[1])}`);
        expect([...out], `au-dessus de ${floor} m`).toEqual([]);
      }
    }
  });

  it("géométrie saine, dans son budget", () => {
    check(geo, c.box);
    expect(parts.length).toBe(c.parts);
    expect(parts.reduce((n, p) => n + p.bas / 3, 0)).toBeLessThan(c.most[0]);
    expect(parts.reduce((n, p) => n + p.tout / 3, 0)).toBeLessThan(c.most[1]);
    expect(statSync(file).size).toBeLessThan(c.most[2]);
  });
});

/** Un morceau de quai entre deux autres n'a rien à montrer. */
const hidden = (id: string, s: Solid): boolean => id === "metro" && s.look === "quai" && Math.min(s.hw, s.hd) < 0.3;
function check(geo: ReturnType<typeof read>["geo"], box: P, from: P = [0, 0, 0]): void {
  const [at, nor, sheet, crown] = [geo.getAttribute("position"), geo.getAttribute("normal"), geo.getAttribute("aSheet"), geo.getAttribute("aCrown")];
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), -at.getZ(i), at.getY(i)];
    if (!(x > from[0] - 0.5 && x < box[0] + 0.5 && y > from[1] - 0.5 && y < box[1] + 0.5 && z > from[2] - 0.01 && z < box[2])) throw new Error(`sommet ${i} en ${x} ; ${y} ; ${z}`);
    if (Math.abs(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i)) - 1) > 0.03) throw new Error(`normale ${i} en ${x} ; ${y} ; ${z}`);
    if (sheet.getX(i) > 11 || crown.getX(i) + crown.getY(i) + crown.getZ(i) > 0) throw new Error(`matière ${i}`);
  }
}

it("une voiture de la rame : géométrie saine, dans son budget, et rien ne luit que ses globes et ses phares", () => {
  const raw = readFileSync(join(MODELS, "metro/rame.glb"));
  const { geo, parts } = read(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  check(geo, [8, 1.5, 4.3], [-8, -1.5, 0]);
  expect(parts[0]!.bas / 3).toBeLessThan(5_000);
  expect(parts[0]!.tout / 3).toBeLessThan(8_000);
  const [at, crown] = [geo.getAttribute("position"), geo.getAttribute("aCrown")];
  const glow = Array.from({ length: at.count }, (_, i) => i).filter((i) => crown.getW(i) > 0);
  expect(glow.length).toBeGreaterThan(40);
  // Sous le plafond, au milieu ; ou en bas, aux deux bouts.
  for (const i of glow) expect(Math.abs(at.getZ(i)) < 0.12 ? at.getY(i) > 3 : Math.abs(at.getX(i)) > 7.9 && at.getY(i) < 1.8, `${at.getX(i)} ; ${at.getY(i)}`).toBe(true);
});

it.each([["grande", false], ["petite", true]] as const)("rue, %s zone : la poutre des arcades arrête un tir là où elle est dessinée, et pas en dessous", (_, small) => {
  const { space } = loadMap("rue", small);
  const stopped = (x: number, z: number): boolean => space.ray(x, 4.4, z, x, 2.6, z, true) < 1.8 - 1e-3;
  const raw = readFileSync(join(MODELS, "rue/rue.glb"));
  const { geo } = read(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  const at = geo.getAttribute("position");
  const drawn = Array.from({ length: at.count }, (_, i): P => [at.getX(i), -at.getZ(i), at.getY(i)]).filter((p) => p[0] > 13.9 && p[0] < 34.1 && Math.abs(p[1] - 4) < 0.05 && p[2] > 2.9 && p[2] < 3.35);
  for (let x = 14.3; x < 34; x += 0.5) {
    expect(stopped(x, 3.12), `${x}`).toBe(true);
    expect(stopped(x, 2.8), `${x}`).toBe([15, 19.5, 24, 28.5, 33].some((p) => Math.abs(p - x) < 0.25));
    expect(drawn.some((p) => p[0] <= x + 1e-3) && drawn.some((p) => p[0] >= x - 1e-3), `${x}`).toBe(true);
  }
});

describe.each(["casino", "metro", "rue"] as const)("le dehors, %s", (id) => {
  const file = join(MODELS, "dehors", `${id}.glb`);
  const raw = readFileSync(file);
  const { geo, parts } = read(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  const at = geo.getAttribute("position");
  const p = (i: number): P => [at.getX(i), -at.getZ(i), at.getY(i)];

  it("chaque entrée est percée : rien de dessiné ne la barre, dans les deux zones", () => {
    const index = geo.index!;
    for (const small of [false, true]) for (const g of mapDef(id, small).entries) {
      const [cx, cy] = [Math.round(Math.cos(g.dir!)), Math.round(Math.sin(g.dir!))];
      for (let i = 0; i < parts[0]!.tout; i += 3) {
        // Un triangle dont un coin est à plus de trente mètres en travers n'existe pas : on écarte d'abord, sans rien allouer.
        const a = index.getX(i);
        if (Math.abs(at.getX(a) - g.x) > 30 || Math.abs(-at.getZ(a) - g.y) > 30) continue;
        const t = [0, 1, 2].map((k) => p(index.getX(i + k)));
        // Dans l'embrasure, du milieu du mur à un mètre devant : le long du mur, vers le dedans, en hauteur.
        const uvh = t.map(([x, y, z]): P => [(x - g.x) * cy + (y - g.y) * cx, (x - g.x) * cx + (y - g.y) * cy, z - g.z0]);
        const [lo, hi] = [0, 1, 2].map((k) => [Math.min(...uvh.map((v) => v[k]!)), Math.max(...uvh.map((v) => v[k]!))]).reduce<[number[], number[]]>(([a, b], [m, n]) => [[...a, m!], [...b, n!]], [[], []]);
        const inside = lo[0]! < 0.7 && hi[0]! > -0.7 && lo[1]! < 0.1 && hi[1]! > -1.3 && lo[2]! < 2.1 && hi[2]! > 0.2;
        if (inside) throw new Error(`${id}, entrée ${g.x} ; ${g.y} : barrée par ${JSON.stringify(t.map((v) => v.map((q) => +q.toFixed(2))))}`);
      }
    }
  });

  it("géométrie saine, dans son budget, et rien de plein là où l'on marche", () => {
    const def = mapDef(id, false);
    const [x0, y0, x1, y1] = def.out;
    const out = new Set<string>();
    const floor = def.entries[0]!.z0;
    for (let i = 0; i < at.count; i++) {
      const [x, y, z] = p(i);
      if (!Number.isFinite(x + y + z) || Math.abs(Math.hypot(geo.getAttribute("normal").getX(i), geo.getAttribute("normal").getY(i), geo.getAttribute("normal").getZ(i)) - 1) > 0.03) throw new Error(`sommet ${i}`);
      const h = z - floor;
      if (h < 0.25 || h > 1.9 || x < x0 || y < y0 || x > x1 || y > y1 || (x > 0 && x < def.w && y > 0 && y < def.d)) continue;
      const near = (s: Solid): boolean => Math.abs(x - s.x) < s.hw + 0.3 && Math.abs(y - s.y) < s.hd + 0.3 && z < s.z1 + 0.4;
      // Contre le bâtiment, un chambranle ou un socle dépasse de peu.
      if (x > -0.3 && x < def.w + 0.3 && y > -0.3 && y < def.d + 0.3) continue;
      if (!def.solids.some((s) => s.z1 > floor + 0.3 && near(s))) out.add(`${Math.floor(x)} ; ${Math.floor(y)}`);
    }
    expect([...out]).toEqual([]);
    expect(parts[0]!.bas / 3).toBeLessThan(42_000);
    expect(statSync(file).size).toBeLessThan(2_400_000);
  });
});

it("le vantail d'une entrée et le rideau de celle qui ne sert pas couvrent toute l'ouverture", () => {
  const raw = readFileSync(join(MODELS, "dehors/portes.glb"));
  const { geo, parts } = read(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  expect(parts.length).toBe(2);
  const at = geo.getAttribute("position");
  for (const p of parts) {
    const v = Array.from({ length: p.tout }, (_, i) => geo.index!.getX(p.de + i));
    const range = (f: (i: number) => number): number[] => [Math.min(...v.map(f)), Math.max(...v.map(f))].map((q) => +q.toFixed(1));
    expect(range((i) => at.getX(i))).toEqual([-0.8, 0.8]);
    expect(range((i) => at.getY(i))).toEqual([0, 2.3]);
    expect(p.tout / 3).toBeLessThan(200);
  }
});
