import { describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Box3, DoubleSide, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector3, type Object3D } from "three";
import { MAP_IDS, Space, indoorsOf, mapDef, train } from "@tripot/shared/theheist";

vi.stubGlobal("location", { search: "" });
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {} }));
const PUBLIC = join(import.meta.dirname, "../../../public");
vi.stubGlobal("fetch", async (u: string) => {
  const f = join(PUBLIC, u.split("?")[0]!);
  return existsSync(f) ? new Response(readFileSync(f)) : new Response(null, { status: 404 });
});
// Sans mémoire de navigateur, chaque lieu garde son ancien décor : le nouveau a son propre test (salle/*.test.ts).
const { WAGONS, lots } = await import("./furnish.js");
const { model } = await import("./objects.js");
const { read } = await import("./salle/salle.js");
const { AMBIANCES } = await import("./ambiance.js");

/** Un seul modèle pour plusieurs volumes voisins : vus en jeu, pas mesurables pièce par pièce. */
const WHOLE = new Set(["echafaud", "portique"]);

/** Un lot cache le volume simple de sa sorte dès qu'il arrive : chaque volume doit alors avoir sa pièce, sinon on se cogne à rien. */
describe("le mobilier posé", () => {
  for (const id of MAP_IDS)
    for (const small of [true, false])
      it(`${id}, ${small ? "petite" : "grande"} zone : aucun volume caché sans pièce à sa place`, () => {
        const def = indoorsOf(mapDef(id, small));
        const all = lots(def);
        for (const look of new Set(all.flatMap((l) => (l.look && !WHOLE.has(l.look) ? [l.look] : [])))) {
          const pieces = all.filter((l) => l.look === look).flatMap((l) => l.pieces);
          const solids = def.solids.filter((s) => s.look === look);
          for (const s of solids) {
            const near = pieces.some((p) => Math.abs(p.x - s.x) <= s.hw + 0.1 && Math.abs(p.y - s.y) <= s.hd + 0.6);
            expect(near, `${look} en ${s.x.toFixed(1)} ; ${s.y.toFixed(1)}`).toBe(true);
          }
        }
      });
});

/** Un volume sans matière se dessine en magenta : une bâche l'a été, le temps d'une photo. */
it("chaque volume des lieux a sa matière", () => {
  // Celles-ci ne passent pas par les matières du lieu : façade par boutique, vitrine, vitre.
  const apart = new Set(["boutique", "vitrine", "vitre"]);
  const bare = MAP_IDS.flatMap((id) => [true, false].flatMap((small) => [...new Set(indoorsOf(mapDef(id, small)).solids.map((s) => s.look))].filter((l) => !apart.has(l) && !AMBIANCES[id].skins[l]).map((l) => `${id} : ${l}`)));
  expect([...new Set(bare)]).toEqual([]);
});

/** Les bouts des voitures ont été dessinés fermés et laissés ouverts par les règles : on tirait au travers. */
it.each(["ancienne", "nouvelle"])("la rame arrête un tir là où elle est dessinée, dans sa longueur comme en travers : l'%s", async (which) => {
  const raw = readFileSync(join(PUBLIC, "models/metro/rame.glb"));
  const fresh = which === "nouvelle";
  const geo = fresh ? read(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer).geo : (await model("wagon"))!.values().next().value!;
  const paint = new MeshBasicMaterial({ side: DoubleSide });
  const cars: Object3D[] = WAGONS.map((p) => {
    const m = new Mesh(geo, paint);
    fresh ? m.position.set(p.x, 0, -p.y) : m.applyMatrix4(new Matrix4().makeRotationY(p.rot ?? 0).setPosition(p.x, p.z ?? 0, -p.y));
    m.updateMatrixWorld();
    return m;
  });
  const def = mapDef("metro", false);
  const space = new Space(def.w, def.d, train());
  const all = new Box3();
  for (const c of cars) all.expandByObject(c);
  expect([all.min.x, all.max.x].map((x) => Math.round(x))).toEqual([4, 52]);
  const ray = new Raycaster();
  const drawn = (x: number, y: number, z: number, dx: number, dy: number, far: number): number => {
    ray.set(new Vector3(x, z, -y), new Vector3(dx, 0, -dy));
    ray.far = far;
    return ray.intersectObjects(cars, false)[0]?.distance ?? far;
  };
  const off: string[] = [];
  // De l'intérieur vers chaque bout, au milieu du couloir et de part et d'autre.
  for (const c of [12, 28, 44]) for (const dir of [-1, 1]) for (const y of [15, 15.5, 16]) for (const z of [2.2, 2.6, 3]) {
    const [a, b] = [drawn(c + dir * 5.5, y, z, dir, 0, 4), space.ray(c + dir * 5.5, y, z, c + dir * 9.5, y, z, false)];
    if (Math.abs(a - b) > 0.2) off.push(`bout ${dir} de la voiture en ${c}, y ${y}, z ${z} : dessin à ${a.toFixed(2)}, règle à ${b.toFixed(2)}`);
  }
  // En travers, tous les 20 cm : flanc, montant, porte ou jour entre deux voitures. Une fenêtre est vide sur le modèle, sa vitre vient des règles.
  const opaque = new Space(def.w, def.d, train().filter((q) => !q.clear));
  const edges = train().flatMap((q) => (q.look === "wagon" && q.z1 - q.z0 > 0.5 && q.hd < 0.1 ? [q.x - q.hw, q.x + q.hw] : []));
  for (let x = 3.9; x < 52.2; x += 0.2) for (const z of [1.5, 2.4]) {
    // Au bord d'un montant, à quelques centimètres près, les deux ont raison.
    if (edges.some((e) => Math.abs(e - x) < 0.12)) continue;
    // Le meneau d'une fenêtre, quelques centimètres, se laisse passer.
    const [a, b] = [Math.max(...[-0.07, 0, 0.07].map((q) => drawn(x + q, 13, z, 0, 1, 6))), opaque.ray(x, 13, z, x, 19, z, false)];
    if (Math.abs(a - b) > 0.35) off.push(`flanc en ${x.toFixed(1)}, z ${z} : dessin à ${a.toFixed(2)}, règle à ${b.toFixed(2)}`);
  }
  expect(off).toEqual([]);
});
