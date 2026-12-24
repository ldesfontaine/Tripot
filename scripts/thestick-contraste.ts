/*
 * Les couples joueur et décor trop proches, décor par décor.  tsx scripts/thestick-contraste.ts [seuil] [--tout]
 */
import { stickColor } from "../apps/client/src/games/thestick/colors.ts";
import { PLAYER_COLORS } from "../packages/shared/src/index.ts";
import { DECORS, EYES, LEAST, gaps, paint, reached } from "./lib/contraste.ts";

const least = Number(process.argv[2] ?? LEAST);
const all = process.argv.includes("--tout");
for (const id of DECORS()) {
  const scene = paint(id);
  for (const color of PLAYER_COLORS)
    for (const [eye, m] of Object.entries(EYES)) {
      const d = reached(gaps(scene, stickColor(color), m));
      if (all || d < least) console.log([id, `#${color.toString(16).padStart(6, "0")}`, eye, d.toFixed(1)].join("\t"));
    }
}
