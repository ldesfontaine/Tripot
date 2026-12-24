import { MAP_IDS, PROPS, loadMap, mapDef, type MapId } from "@tripot/shared/theheist";
import { qualityPref } from "../common/prefs.js";
import { fetchSheets } from "../common/matter/sheets.js";
import { fetchModel } from "../common/models/glb.js";
import { detailModels } from "./details.js";
import { backdropModels } from "./fonds.js";
import { lots } from "./furnish.js";
import { gearModels } from "./gear.js";
import { lampModels } from "./lamps.js";
import { SHEETS_OF, fineMatter } from "./matters.js";
import { passageModels } from "./passages.js";
import { peopleModels, preloadPeople } from "./people.js";
import { bakeSome } from "./place.js";
import { newRoom } from "./salle/plan.js";
import { fetchSalle } from "./salle/salle.js";

/*
 * Pendant l'attente en salle : le code 3D et les modèles arrivent dans le cache du navigateur. La partie s'ouvre
 * alors meublée, même loin du serveur.
 */
let done: Promise<void> | null = null;
const kept = new Set<MapId>();
/** `map` : le lieu choisi dans la salle. Tiré au sort, on ne prend que les modèles de chacun : ses images viendront avec la manche. */
export async function preload(map: MapId | "hasard"): Promise<void> {
  await (done ??= common());
  for (const id of map === "hasard" ? MAP_IDS : [map]) {
    if (kept.has(id) || !newRoom(id)) continue;
    if (map !== "hasard") kept.add(id);
    await fetchSalle(id, map === "hasard" ? null : 512);
  }
}

async function common(): Promise<void> {
  void import("./stage.js").catch(() => {});
  const names = [...peopleModels(), ...gearModels(), ...lampModels(), ...passageModels(), ...PROPS.map((p) => p.id), "wagon", ...MAP_IDS.flatMap((id) => lots(mapDef(id)).map((l) => l.model)), ...backdropModels(), ...detailModels()];
  const list = [...new Set(names)].filter((n) => n !== "voiture");
  const next = async (): Promise<void> => {
    for (let n = list.shift(); n; n = list.shift()) await fetchModel(`theheist/${n}`).catch(() => {});
  };
  await Promise.all([next(), next(), next()]);
  // Le cran retenu la dernière fois sur cette machine ; sans souvenir, le moyen.
  const q = qualityPref.get();
  await preloadPeople(q === "auto" ? Number(localStorage.getItem("tripot.theheist.cran") ?? 1) : q === "haute" ? 0 : q === "moyenne" ? 1 : 2);
  // La petite taille d'abord : elle sert à trois crans sur quatre, et la grande arrive sans elle.
  if (fineMatter.get()) await fetchSheets(512, [...new Set(Object.values(SHEETS_OF).flat())]);
  // Puis la lumière des lieux, dans les temps morts de la page.
  const idle = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 60));
  const bake = (): void => {
    // Petite et grande zone : on ne sait pas encore à combien on jouera.
    if (![true, false].every((small) => MAP_IDS.every((id) => bakeSome(id, 6, small)))) return void idle(bake);
    // Les chemins au sol, un lieu à la fois.
    const next = ways.shift();
    if (next) (loadMap(next).nav, idle(bake));
  };
  const ways = [...MAP_IDS];
  idle(bake);
}
