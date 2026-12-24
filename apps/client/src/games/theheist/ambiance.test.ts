import { describe, expect, it } from "vitest";
import { MAP_IDS, indoorsOf, mapDef } from "@tripot/shared/theheist";
import { AMBIANCES } from "./ambiance.js";

/** Dessinés à part : façade de chaque boutique, vitres, vitrine de la cible. */
const APART = new Set(["boutique", "vitre", "vitrine"]);

describe("les volumes des lieux", () => {
  it("ont tous leur matière, en petite et en grande zone : aucun ne reste de la couleur par défaut (le dehors a les siennes, dans outdoors.ts)", () => {
    for (const id of MAP_IDS)
      for (const small of [true, false])
        for (const { look } of indoorsOf(mapDef(id, small)).solids) if (!APART.has(look)) expect(AMBIANCES[id].skins, `${look}, ${id}${small ? ", petite zone" : ""}`).toHaveProperty(look);
  });
});
