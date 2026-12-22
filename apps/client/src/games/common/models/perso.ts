import * as THREE from "three";
import { dressMaterial, type SkinSource } from "./material.js";

/*
 * Personnages à images (docs/MODELES.md, « Personnages réalistes ») : le même squelette et les mêmes points d'attache que les
 * autres, et trois images WebP à côté du modèle. `haut` et `moyen` : couleur, relief et occlusion-rugosité-métal en 1024 ;
 * `bas` : couleur et relief seuls, en 512, l'ombre des plis déjà dans la couleur.
 */

export type PersoQuality = "haut" | "moyen" | "bas";
const cache = new Map<string, Promise<THREE.Texture>>();

function image(path: string, color: boolean): Promise<THREE.Texture> {
  let t = cache.get(path);
  if (!t)
    cache.set(path, (t = new THREE.TextureLoader().loadAsync(`/models/${path}.webp`).then((x) => {
      x.flipY = false;
      x.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      x.anisotropy = 4;
      return x;
    })));
  return t;
}

/** Le nœud du modèle à dessiner pour cette qualité. */
export const persoNode = (id: string, q: PersoQuality): string => (q === "haut" ? `${id}_haut` : q === "moyen" ? id : `${id}_bas`);

/** Matière d'un personnage. En `bas`, une matière mate sans reflet : la moins chère. */
export async function persoMaterial(path: string, q: PersoQuality, skin: SkinSource): Promise<THREE.Material> {
  if (q === "bas") {
    const [map, normalMap] = await Promise.all([image(`${path}-bas-couleur`, true), image(`${path}-bas-relief`, false)]);
    return dressMaterial(new THREE.MeshLambertMaterial({ map, normalMap, vertexColors: true }), { skin });
  }
  const [map, normalMap, orm] = await Promise.all([image(`${path}-haut-couleur`, true), image(`${path}-haut-relief`, false), image(`${path}-haut-orm`, false)]);
  return dressMaterial(new THREE.MeshStandardMaterial({ map, normalMap, aoMap: orm, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, vertexColors: true }), { skin });
}
