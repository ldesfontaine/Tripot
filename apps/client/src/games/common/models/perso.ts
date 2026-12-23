import * as THREE from "three";
import { modelUrl, RELIEF_CUIT } from "./glb.js";
import { dressMaterial, type SkinSource } from "./material.js";

/*
 * Personnages à images (docs/MODELES.md, « Personnages réalistes ») : le même squelette et les mêmes points d'attache que les
 * autres, et trois images WebP à côté du modèle. `haut` et `moyen` : couleur, relief et occlusion-rugosité-métal, en 1024 et 512 ;
 * `bas` : couleur et relief seuls, en 512, l'ombre des plis déjà dans la couleur.
 */

export type PersoQuality = "haut" | "moyen" | "bas";
const cache = new Map<string, Promise<THREE.Texture>>();

/** Une coupure réseau ne laisse pas un personnage sans habits : on réessaie, de plus en plus tard. */
async function fetchImage(path: string): Promise<THREE.Texture> {
  for (let wait = 400; ; wait *= 2) {
    try {
      return await new THREE.TextureLoader().loadAsync(modelUrl(path, "webp"));
    } catch (e) {
      if (wait > 30_000) throw e;
    }
    await new Promise((ok) => setTimeout(ok, wait));
  }
}
function image(path: string, color: boolean): Promise<THREE.Texture> {
  let t = cache.get(path);
  if (!t) {
    t = fetchImage(path).then((x) => {
      x.flipY = false;
      x.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      x.anisotropy = 4;
      return x;
    });
    // Un échec ne reste pas : la partie suivante redemande l'image.
    t.catch(() => cache.delete(path));
    cache.set(path, t);
  }
  return t;
}
/** Range les images d'un personnage dans le cache du navigateur, sans les déplier. */
export const fetchPerso = async (path: string, q: PersoQuality): Promise<void> => {
  for (const k of q === "bas" ? ["couleur", "relief"] : ["couleur", "relief", "orm"]) await (await fetch(modelUrl(`${path}-${q}-${k}`, "webp"), { priority: "low" } as RequestInit)).arrayBuffer();
};

/** Le nœud du modèle à dessiner pour cette qualité. */
export const persoNode = (id: string, q: PersoQuality): string => (q === "haut" ? `${id}_haut` : q === "moyen" ? id : `${id}_bas`);

/** Les images d'un personnage ou de son arme, partagées par toute la page. */
export async function persoImages(path: string, q: PersoQuality): Promise<{ map: THREE.Texture; normalMap: THREE.Texture; orm?: THREE.Texture }> {
  const [map, normalMap, orm] = await Promise.all([image(`${path}-${q}-couleur`, true), image(`${path}-${q}-relief`, false), q === "bas" ? undefined : image(`${path}-${q}-orm`, false)]);
  return orm ? { map, normalMap, orm } : { map, normalMap };
}

/** Part de la hauteur de l'image commune prise par le corps ; l'arme est dessous, deux fois plus petite. */
const CORPS = 2 / 3;
const pairs = new Map<string, Promise<{ map: THREE.Texture; normalMap: THREE.Texture }>>();
/** Au plus léger, un corps et son arme partagent leurs images : un seul dessin pour les deux. Leurs UV passent par `pairUv`. */
export function persoPair(body: string, gun: string): Promise<{ map: THREE.Texture; normalMap: THREE.Texture }> {
  let p = pairs.get(body);
  if (!p) {
    p = Promise.all([persoImages(body, "bas"), persoImages(gun, "bas")]).then(([a, c]) => {
      const one = (of: "map" | "normalMap"): THREE.Texture => {
        const [up, down] = [a[of].image as HTMLImageElement, c[of].image as HTMLImageElement];
        const board = document.createElement("canvas");
        board.width = up.width;
        board.height = Math.round(up.height / CORPS);
        const g = board.getContext("2d")!;
        g.drawImage(up, 0, 0);
        g.drawImage(down, 0, up.height, up.width / 2, board.height - up.height);
        const x = new THREE.CanvasTexture(board);
        x.flipY = false;
        x.colorSpace = a[of].colorSpace;
        x.anisotropy = 4;
        return x;
      };
      return { map: one("map"), normalMap: one("normalMap") };
    });
    p.catch(() => pairs.delete(body));
    pairs.set(body, p);
  }
  return p;
}
/** Place les UV d'une copie dans l'image commune. */
export function pairUv(geo: THREE.BufferGeometry, gun: boolean): THREE.BufferGeometry {
  const uv = geo.getAttribute("uv")!;
  for (let i = 0; i < uv.count; i++) gun ? uv.setXY(i, uv.getX(i) / 2, CORPS + uv.getY(i) * (1 - CORPS)) : uv.setY(i, uv.getY(i) * CORPS);
  return geo;
}

/** Matière d'un personnage sous des lampes ordinaires. En `bas`, une matière mate sans reflet : la moins chère. */
export async function persoMaterial(path: string, q: PersoQuality, skin: SkinSource): Promise<THREE.Material> {
  const { orm, ...x } = await persoImages(path, q);
  if (!orm) return dressMaterial(new THREE.MeshLambertMaterial({ ...x, normalScale: RELIEF_CUIT, vertexColors: true, side: THREE.DoubleSide }), { skin });
  return dressMaterial(new THREE.MeshStandardMaterial({ ...x, normalScale: RELIEF_CUIT, aoMap: orm, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, vertexColors: true, side: THREE.DoubleSide }), { skin });
}
