import { ARENAS, arenaOf, terrainId } from "@tripot/shared";
import { describe, expect, it } from "vitest";
import { coversGround } from "./card.js";
import { bareOf, viewOf } from "./flat.js";

/** La carte telle qu'elle se pose en 1366 x 768 : sous le chrono, au milieu. */
const SIZE = { width: 1366, height: 768 };
const CARD = { left: 233, right: 1133, bottom: 165 };
const covers = (id: string, lift = 0): boolean => {
  const a = arenaOf({ arena: id });
  const view = viewOf(a, SIZE.width, SIZE.height - lift);
  return coversGround(a, bareOf(a), view, { width: SIZE.width, height: SIZE.height - lift }, { ...CARD, bottom: CARD.bottom - lift });
};

describe("la carte des touches, en haut", () => {
  it("ne couvre aucun sol sur les lieux faits à la main", () => {
    for (const id of Object.keys(ARENAS)) expect(covers(id), id).toBe(false);
  });

  it("voit une tour qui monte jusqu'à elle, et l'arène cadrée dessous la libère", () => {
    const tour = terrainId("tour", "toits", 4, 2);
    expect(covers(tour)).toBe(true);
    expect(covers(tour, CARD.bottom)).toBe(false);
  });
});
