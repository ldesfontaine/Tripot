import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { stickColor } from "../apps/client/src/games/thestick/colors.ts";
import { DARK } from "../apps/client/src/games/thestick/things.ts";
import { PLAYER_COLORS } from "../packages/shared/src/index.ts";
import { CENTRE_LEAST, DECORS, EYES, LEAST, SOL_LEAST, gaps, light, paint, reached } from "./lib/contraste.ts";

/*
 * Les bonshommes de TheStick restent visibles sur chaque décor tel qu'il est dessiné, sans que le décor vire au noir.
 * La liste des écarts : tsx scripts/thestick-contraste.ts
 */

/** Clarté du centre et détachement des plateformes de chaque décor sur 78cf657. */
const BEFORE = JSON.parse(readFileSync(new URL("./lib/clarte-78cf657.json", import.meta.url), "utf8")) as Record<string, { centre: number; sol: number }>;
/** Les objets sont des silhouettes sombres : un décor trop noir les ferait disparaître. Sous 12, leur forme se devine mal. */
const ITEMS_LEAST = 12;

describe("TheStick, chaque couleur sur chaque décor", () => {
  const decors = DECORS();
  // Les onze lieux faits à la main, et chaque lieu à chacune de ses cinq heures.
  it("couvre tous les décors", () => {
    expect(decors.length).toBeGreaterThanOrEqual(66);
    expect(Object.keys(BEFORE).sort()).toEqual([...decors].sort());
  });

  it.each(decors)(
    "%s",
    (id) => {
      const scene = paint(id);
      const lost: string[] = [];
      for (const color of PLAYER_COLORS)
        for (const [eye, m] of Object.entries(EYES)) {
          const d = reached(gaps(scene, stickColor(color), m));
          if (d < LEAST) lost.push(`#${color.toString(16).padStart(6, "0")} en vision ${eye} : ${d.toFixed(1)}`);
        }
      expect(lost).toEqual([]);
      expect(reached(gaps(scene, DARK, EYES.normale!)), "les objets").toBeGreaterThanOrEqual(ITEMS_LEAST);
      const { centre, sol } = light(id);
      expect(centre, "la clarté du centre").toBeGreaterThanOrEqual(BEFORE[id]!.centre * CENTRE_LEAST);
      expect(sol, "les plateformes sur le fond").toBeGreaterThanOrEqual(SOL_LEAST);
    },
    120_000,
  );
});
