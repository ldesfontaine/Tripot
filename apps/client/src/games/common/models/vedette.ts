import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { modelUrl, RELIEF_CUIT } from "./glb.js";

/*
 * Objets vedettes (docs/VEDETTES.md) : un GLB sans image, avec ses UV, et ses images WebP à côté. Une matière physique par
 * image : couleur, relief, puis occlusion, rugosité et métal dans une seule. Le grain fin du drap et du cuir vient de deux
 * petites images répétées, communes à tous les objets.
 */

export type HeroQuality = "pc" | "laptop";
const cache = new Map<string, Promise<THREE.Texture>>();
/** Une image n'est chargée et envoyée à la carte qu'une fois par page. */
function image(name: string, color: boolean, repeat = false): Promise<THREE.Texture> {
  let t = cache.get(name);
  if (!t)
    cache.set(name, (t = new THREE.TextureLoader().loadAsync(modelUrl(`vedette/${name}`, "webp")).then((x) => {
      x.flipY = false;
      x.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      x.anisotropy = 8;
      if (repeat) x.wrapS = x.wrapT = THREE.RepeatWrapping;
      return x;
    })));
  return t;
}

/** Grain fin en coordonnées de l'objet : `vDetail` dit où il y a du drap (r) ou du cuir (g). */
function grain<M extends THREE.MeshStandardMaterial>(mat: M, fibre: THREE.Texture, cuir: THREE.Texture): M {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uFibre = { value: fibre };
    s.uniforms.uCuir = { value: cuir };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 color; varying vec3 vDetail; varying vec3 vPlaceObjet;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvDetail = color.rgb; vPlaceObjet = (modelMatrix * vec4(position, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D uFibre; uniform sampler2D uCuir; varying vec3 vDetail; varying vec3 vPlaceObjet;")
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        {
          // Le grain s'efface avec la distance : il ne doit jamais scintiller.
          float pres = 1.0 - smoothstep(1.2, 3.5, length(vViewPosition));
          vec2 g = vec2(0.0);
          if (vDetail.r * pres > 0.01) g += (texture2D(uFibre, vPlaceObjet.xz * 7.4).xy * 2.0 - 1.0) * 0.55 * vDetail.r;
          if (vDetail.g * pres > 0.01) g += (texture2D(uCuir, vec2(atan(vPlaceObjet.z, vPlaceObjet.x) * 7.0, length(vPlaceObjet.xz) * 6.0 + vPlaceObjet.y * 6.0)).xy * 2.0 - 1.0) * 0.45 * vDetail.g;
          normal = normalize(normal + (g.x * normalize(dFdx(vViewPosition)) + g.y * normalize(dFdy(vViewPosition))) * pres * -1.0);
        }`,
      );
  };
  mat.customProgramCacheKey = () => "vedette:grain";
  return mat;
}

export interface Hero {
  /** À poser au sol, l'avant vers +Z. */
  fixe: THREE.Mesh;
  /** Ce qui tourne sur l'axe vertical de l'objet. */
  rotor: THREE.Mesh | null;
  triangles: number;
}

/** Les images d'une matière, versionnées avec les modèles. */
const pictures = (name: string, part: string, quality: HeroQuality): Promise<[THREE.Texture, THREE.Texture, THREE.Texture]> =>
  Promise.all([image(`${name}-${part}-couleur-${quality}`, true), image(`${name}-${part}-relief-${quality}`, false), image(`${name}-${part}-orm-${quality}`, false)]);

/** Un morceau de l'objet par matière, avec ses images : à éclairer comme on veut. `rotor` : ce qui tourne sur l'axe vertical. */
export interface HeroPart {
  geo: THREE.BufferGeometry;
  images: { map: THREE.Texture; normalMap: THREE.Texture; orm: THREE.Texture };
  rotor: boolean;
}
export async function heroParts(name: string, cran: "haut" | "bas", quality: HeroQuality): Promise<HeroPart[]> {
  const gltf = await new GLTFLoader().loadAsync(modelUrl(`vedette/${name}`));
  const out: Promise<HeroPart>[] = [];
  gltf.scene.updateMatrixWorld(true);
  for (const node of [cran, `${cran}_rotor`])
    gltf.scene.getObjectByName(node)?.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const geo = loose(m.geometry).applyMatrix4(m.matrixWorld);
      geo.getAttribute("color").array.fill(1);
      geo.computeBoundingSphere();
      out.push(pictures(name, (m.material as THREE.Material).name, quality).then(([map, normalMap, orm]) => ({ geo, images: { map, normalMap, orm }, rotor: node !== cran })));
    });
  return Promise.all(out);
}

/** `cran` : modèle « haut » ou « bas » ; `quality` : taille des images. Les géométries sont prêtes pour InstancedMesh. */
export async function loadHero(name: string, cran: "haut" | "bas", quality: HeroQuality): Promise<Hero> {
  const gltf = await new GLTFLoader().loadAsync(modelUrl(`vedette/${name}`));
  const [fibre, cuir] = quality === "pc" ? await Promise.all([image("grain-drap", false, true), image("grain-cuir", false, true)]) : [null, null];
  const mats = new Map<string, Promise<THREE.MeshStandardMaterial>>();
  const matter = (part: string): Promise<THREE.MeshStandardMaterial> => {
    let m = mats.get(part);
    if (!m)
      mats.set(part, (m = Promise.all([image(`${name}-${part}-couleur-${quality}`, true), image(`${name}-${part}-relief-${quality}`, false), image(`${name}-${part}-orm-${quality}`, false)]).then(([map, normalMap, orm]) => {
        const x = new THREE.MeshStandardMaterial({ map, normalMap, normalScale: RELIEF_CUIT, aoMap: orm, roughnessMap: orm, metalnessMap: orm, metalness: 1, roughness: 1 });
        return fibre && cuir && part === "plateau" ? grain(x, fibre, cuir) : x;
      })));
    return m;
  };
  let triangles = 0;
  const build = async (node: string): Promise<THREE.Mesh | null> => {
    const o = gltf.scene.getObjectByName(node);
    if (!o) return null;
    o.updateMatrixWorld(true);
    // glTF range chaque matière dans son maillage : on les réunit en groupes d'une seule géométrie.
    const parts = (o as THREE.Mesh).isMesh ? [o as THREE.Mesh] : (o.children.filter((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh[]);
    const materials = await Promise.all(parts.map((p) => matter((p.material as THREE.Material).name)));
    const geo = merge(parts.map((p) => loose(p.geometry).applyMatrix4(p.matrixWorld)));
    triangles += geo.index!.count / 3;
    return new THREE.Mesh(geo, materials.length === 1 ? materials[0]! : materials);
  };
  const fixe = (await build(cran))!;
  const rotor = await build(`${cran}_rotor`);
  return { fixe, rotor, triangles };
}

/** Les sommets sont rangés en entiers : on les déplie avant de les mettre à l'échelle, sinon ils s'arrondiraient tous au même point. */
function loose(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [k, q] of Object.entries(geo.attributes)) {
    const a = new Float32Array(q.count * q.itemSize);
    for (let i = 0; i < q.count; i++) for (let c = 0; c < q.itemSize; c++) a[i * q.itemSize + c] = q.getComponent(i, c);
    out.setAttribute(k, new THREE.BufferAttribute(a, q.itemSize));
  }
  return out.setIndex(geo.index);
}

/** Plusieurs géométries en une, un groupe par matière. */
function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const k of ["position", "normal", "uv", "color"]) {
    const size = list[0]!.attributes[k]!.itemSize;
    const a = new Float32Array(list.reduce((s, g) => s + g.attributes[k]!.count, 0) * size);
    let at = 0;
    for (const g of list) for (let i = 0, q = g.attributes[k]!; i < q.count; i++) for (let c = 0; c < size; c++) a[at++] = q.getComponent(i, c);
    out.setAttribute(k, new THREE.BufferAttribute(a, size));
  }
  const index: number[] = [];
  let from = 0;
  list.forEach((g, i) => {
    out.addGroup(index.length, g.index!.count, i);
    for (let k = 0; k < g.index!.count; k++) index.push(from + g.index!.getX(k));
    from += g.attributes.position!.count;
  });
  out.setIndex(from < 65536 ? new THREE.BufferAttribute(new Uint16Array(index), 1) : index);
  out.computeBoundingSphere();
  return out;
}
