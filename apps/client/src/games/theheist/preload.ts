import { MAP_IDS, PROPS, mapDef } from "@tripot/shared/theheist";
import { fetchModel } from "../common/models/glb.js";
import { backdropModels } from "./fonds.js";
import { lots } from "./furnish.js";

/*
 * Pendant l'attente en salle : le code 3D et les modèles arrivent dans le cache du navigateur. La partie s'ouvre
 * alors meublée, même loin du serveur. Rien n'est lu ni gardé en mémoire ici.
 */
let done = false;
export async function preload(): Promise<void> {
  if (done) return;
  done = true;
  void import("./stage.js");
  const names = ["animations", "voleur", "vigile", ...PROPS.map((p) => p.id), "vitrine", "enregistreuse", "wagon", ...MAP_IDS.flatMap((id) => lots(mapDef(id)).map((l) => l.model)), ...backdropModels()];
  const list = [...new Set(names)].filter((n) => n !== "voiture");
  const next = async (): Promise<void> => {
    for (let n = list.shift(); n; n = list.shift()) await fetchModel(`theheist/${n}`).catch(() => {});
  };
  await Promise.all([next(), next(), next()]);
}
