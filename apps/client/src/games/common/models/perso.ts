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

/** Les images d'un personnage ou de son arme, partagées par toute la page. */
export async function persoImages(path: string, q: PersoQuality): Promise<{ map: THREE.Texture; normalMap: THREE.Texture; orm?: THREE.Texture }> {
  const size = q === "bas" ? "bas" : "haut";
  const [map, normalMap, orm] = await Promise.all([image(`${path}-${size}-couleur`, true), image(`${path}-${size}-relief`, false), q === "bas" ? undefined : image(`${path}-haut-orm`, false)]);
  return orm ? { map, normalMap, orm } : { map, normalMap };
}

/** Matière d'un personnage sous des lampes ordinaires. En `bas`, une matière mate sans reflet : la moins chère. */
export async function persoMaterial(path: string, q: PersoQuality, skin: SkinSource): Promise<THREE.Material> {
  const { orm, ...x } = await persoImages(path, q);
  if (!orm) return dressMaterial(new THREE.MeshLambertMaterial({ ...x, vertexColors: true, side: THREE.DoubleSide }), { skin });
  return dressMaterial(new THREE.MeshStandardMaterial({ ...x, aoMap: orm, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, vertexColors: true, side: THREE.DoubleSide }), { skin });
}
