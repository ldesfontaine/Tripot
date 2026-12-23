import { expect, it } from "vitest";
import { MAP_IDS, loadMap } from "./maps.js";
import { movingOf } from "./sim.js";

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
