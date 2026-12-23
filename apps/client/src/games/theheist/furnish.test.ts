import { describe, expect, it, vi } from "vitest";
import { MAP_IDS, mapDef } from "@tripot/shared/theheist";

vi.stubGlobal("location", { search: "" });
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {} }));
const { lots } = await import("./furnish.js");

/** Un seul modèle pour plusieurs volumes voisins : vus en jeu, pas mesurables pièce par pièce. */
const WHOLE = new Set(["echafaud", "portique"]);

/** Un lot cache le volume simple de sa sorte dès qu'il arrive : chaque volume doit alors avoir sa pièce, sinon on se cogne à rien. */
describe("le mobilier posé", () => {
  for (const id of MAP_IDS)
    for (const small of [true, false])
      it(`${id}, ${small ? "petite" : "grande"} zone : aucun volume caché sans pièce à sa place`, () => {
        const def = mapDef(id, small);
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
