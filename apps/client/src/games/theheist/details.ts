import * as THREE from "three";
import type { MapId } from "@tripot/shared/theheist";
import { loadModel } from "../common/models/glb.js";
import { dressMaterial } from "../common/models/material.js";
import { CASINO } from "./details-casino.js";
import { METRO } from "./details-metro.js";
import { RUE } from "./details-rue.js";
import { pose } from "./objects.js";
import { placeMaterial, type Light } from "./place.js";

/*
 * Les petits détails d'un lieu : ce qu'on pose sur les meubles, ce qu'on colle aux murs, ce qui bouge un peu. Rien ici
 * n'arrête personne. Tout est fondu en peu de maillages, et tout mouvement se calcule sur la carte graphique :
 * rien à faire à chaque image. Un lieu = `details-<map>.ts` (les places) et `models/theheist/details_<map>.glb` (un nœud par pièce).
 *
 * Repère des maps : x est, y nord, z haut ; `dir` est la direction que regarde l'avant de la pièce ou de l'image.
 */

/** x, y, z, dir, et l'échelle. */
export type Pose = readonly [x: number, y: number, z: number, dir: number, scale?: number];

/** Une image de l'atlas, dessinée au chargement : rien à télécharger. `dessine` travaille en pixels, coin haut gauche en 0, 0. */
export interface Dessin {
  w: number;
  h: number;
  /** `k` : numéro de la vue, pour un écran qui change. */
  dessine(g: CanvasRenderingContext2D, w: number, h: number, k: number): void;
  /** Nombre de vues, et durée de chacune (s). */
  vues?: number;
  cadence?: number;
}

export interface Collage {
  image: string;
  /** Centre. `dir` : ce que regarde l'image, ou vers où pointe son haut si elle est posée à plat. */
  x: number;
  y: number;
  z: number;
  dir: number;
  /** Largeur en mètres ; la hauteur suit les proportions du dessin. */
  l: number;
  plat?: boolean;
  /** Penchée, en radians. */
  tourne?: number;
  /** Lumière émise, pour un écran ou un caisson : 0,6 à 1. */
  lueur?: number;
}

export interface Mobile {
  piece: string;
  at: Pose;
  /** Axe et pivot, dans le repère de la pièce : x à sa droite, y vers le haut, z vers l'avant. */
  axe?: readonly [number, number, number];
  pivot?: readonly [number, number, number];
  /** Tours continus (rad/s), ou balancement [amplitude, rad/s]. */
  tourne?: number;
  balance?: readonly [number, number];
  phase?: number;
  /** S'envole quand on approche : déplacement (x, y, z de la map), et distance qui le déclenche. Le balancement sert alors de battement d'ailes. */
  envol?: readonly [number, number, number, number];
}

export interface Details {
  /** Pièces fixes, par nœud du fichier. */
  pieces: Record<string, readonly Pose[]>;
  /** Pièces gardées au cran bas : les grandes, celles qui servent de repère. */
  grandes: ReadonlySet<string>;
  /** Découpe en travées [est-ouest, nord-sud] : un appel de dessin par case, seulement si on la voit. */
  coupe: readonly [number, number];
  dessins: Record<string, Dessin>;
  collages: readonly Collage[];
  mobiles: readonly Mobile[];
  /** Bouches de vapeur : x, y, z, hauteur du panache. */
  vapeurs: readonly (readonly [number, number, number, number])[];
}

const LIEUX: Record<MapId, Details> = { rue: RUE, casino: CASINO, metro: METRO };
/** Fichiers à charger d'avance. */
export const detailModels = (): string[] => (Object.keys(LIEUX) as MapId[]).filter((id) => Object.keys(LIEUX[id].pieces).length || LIEUX[id].mobiles.length).map((id) => `details_${id}`);

const CALM = matchMedia("(prefers-reduced-motion: reduce)");
const ATLAS = 2048;
const m = new THREE.Matrix4();
const v = new THREE.Vector3();
const n3 = new THREE.Matrix3();

/** Pièces posées et fondues en une géométrie. */
class Fonte {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly glow: number[] = [];
  private readonly index: number[] = [];
  private readonly extra: Record<string, { size: number; data: number[] }> = {};
  get empty(): boolean {
    return !this.index.length;
  }
  add(g: THREE.BufferGeometry, at: Pose, extra?: Record<string, readonly number[]>): void {
    pose(m, at[0], at[1], at[2], at[3], at[4] ?? 1, at[4] ?? 1);
    n3.getNormalMatrix(m);
    const [p, n, c, l] = ["position", "normal", "color", "glow"].map((k) => g.attributes[k]!) as [THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute];
    const from = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(n3).normalize();
      this.nor.push(v.x, v.y, v.z);
      this.col.push(c.getX(i), c.getY(i), c.getZ(i));
      this.glow.push(l.getX(i));
      if (extra) for (const [k, q] of Object.entries(extra)) (this.extra[k] ??= { size: q.length, data: [] }).data.push(...q);
    }
    const ix = g.index!;
    for (let i = 0; i < ix.count; i++) this.index.push(from + ix.getX(i));
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const set = (k: string, d: number[], size: number): unknown => g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(d), size));
    set("position", this.pos, 3), set("normal", this.nor, 3), set("color", this.col, 3), set("glow", this.glow, 1);
    set("tint", new Array(this.glow.length).fill(0), 1);
    for (const [k, e] of Object.entries(this.extra)) set(k, e.data, e.size);
    g.setIndex(this.pos.length / 3 < 65536 ? new THREE.BufferAttribute(new Uint16Array(this.index), 1) : this.index);
    g.computeBoundingSphere();
    return g;
  }
}

/** Ajoute du code à un matériau du lieu, après ses propres retouches. */
function patch<M extends THREE.Material>(mat: M, key: string, f: (s: THREE.WebGLProgramParametersWithUniforms) => void): M {
  const before = mat.onBeforeCompile;
  const old = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (s, r) => (before.call(mat, s, r), f(s));
  mat.customProgramCacheKey = () => `${old()}:${key}`;
  return mat;
}

/** Range les dessins sur des étagères, du plus haut au plus bas, et les peint. */
function atlas(dessins: Record<string, Dessin>): { map: THREE.CanvasTexture; place: Map<string, [u: number, v: number, w: number, h: number]> } {
  const GAP = 6;
  const list = Object.entries(dessins).sort(([, a], [, b]) => b.h - a.h);
  const at = new Map<string, [number, number]>();
  let [x, y, row] = [0, 0, 0];
  for (const [k, d] of list) {
    const w = (d.w + GAP) * (d.vues ?? 1);
    if (x + w > ATLAS) (x = 0), (y += row), (row = 0);
    at.set(k, [x, y]);
    x += w;
    row = Math.max(row, d.h + GAP);
  }
  const c = document.createElement("canvas");
  c.width = ATLAS;
  c.height = Math.max(4, Math.ceil((y + row) / 4) * 4);
  const g = c.getContext("2d")!;
  const place = new Map<string, [number, number, number, number]>();
  for (const [k, d] of list) {
    const [px, py] = at.get(k)!;
    for (let i = 0; i < (d.vues ?? 1); i++) {
      g.save();
      g.beginPath();
      g.translate(px + i * (d.w + GAP), py);
      g.rect(0, 0, d.w, d.h);
      g.clip();
      d.dessine(g, d.w, d.h, i);
      g.restore();
    }
    place.set(k, [px / c.width, 1 - (py + d.h) / c.height, d.w / c.width, d.h / c.height]);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return { map, place };
}

/** Toutes les images du lieu en un maillage, deux triangles chacune. */
function collages(d: Details, light: Light, vie: { value: number }): THREE.Mesh | null {
  if (!d.collages.length) return null;
  const { map, place } = atlas(d.dessins);
  const [pos, nor, uv, glow, defile]: number[][] = [[], [], [], [], []];
  const [a, b, face] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const k of d.collages) {
    const q = d.dessins[k.image];
    const r = place.get(k.image);
    if (!q || !r) continue;
    const h = (k.l * q.h) / q.w;
    // `a` va vers la droite de l'image, `b` vers son haut.
    const side = k.dir + (k.plat ? -Math.PI / 2 : Math.PI / 2);
    a.set(Math.cos(side), 0, -Math.sin(side));
    k.plat ? (b.set(Math.cos(k.dir), 0, -Math.sin(k.dir)), face.set(0, 1, 0)) : (b.set(0, 1, 0), face.set(Math.cos(k.dir), 0, -Math.sin(k.dir)));
    if (k.tourne) a.applyAxisAngle(face, k.tourne), b.applyAxisAngle(face, k.tourne);
    for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] as const) {
      v.set(k.x, k.z, -k.y).addScaledVector(a, (s - 0.5) * k.l).addScaledVector(b, (t - 0.5) * h).addScaledVector(face, 0.008);
      pos!.push(v.x, v.y, v.z);
      nor!.push(face.x, face.y, face.z);
      uv!.push(r[0] + r[2] * s, r[1] + r[3] * t);
      glow!.push(k.lueur ?? 0);
      defile!.push(r[2] + 6 / ATLAS, q.vues ?? 1, q.cadence ?? 1);
    }
  }
  const g = new THREE.BufferGeometry();
  const count = pos!.length / 3;
  for (const [k, w, size] of [["position", pos!, 3], ["normal", nor!, 3], ["uv", uv!, 2], ["glow", glow!, 1], ["defile", defile!, 3], ["color", new Array(count * 3).fill(1), 3], ["tint", new Array(count).fill(0), 1]] as const) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(w), size));
  g.computeBoundingSphere();
  const mat = patch(dressMaterial(placeMaterial(light)), "images", (s) => {
    s.uniforms.uVie = vie;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 defile; uniform float uTime; uniform float uVie;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv.x += defile.x * floor(mod(uTime * uVie / defile.z, defile.y));");
  });
  Object.assign(mat, { map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/** Matière de ce qui bouge : pivot, axe et geste portés par les sommets. */
const mobileMaterial = (light: Light, vie: { value: number }): THREE.Material =>
  patch(dressMaterial(placeMaterial(light)), "mobiles", (s) => {
    s.uniforms.uVie = vie;
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec3 pivot; attribute vec3 axe; attribute vec4 geste; attribute vec4 envol; uniform float uTime; uniform float uVie;
        vec3 autour(vec3 p, vec3 k, float a) { return p * cos(a) + cross(k, p) * sin(a) + k * dot(k, p) * (1.0 - cos(a)); }`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
        float parti = envol.w > 0.0 ? uVie * (1.0 - smoothstep(envol.w * 0.72, envol.w, distance(cameraPosition, pivot))) : 0.0;
        float vole = envol.w > 0.0 ? 4.0 * parti * (1.0 - parti) : 1.0;
        float angle = (geste.x * uTime + geste.y * sin(uTime * geste.z + geste.w) * vole) * uVie;
        objectNormal = autour(objectNormal, axe, angle);`,
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed = autour(transformed - pivot, axe, angle) + pivot + envol.xyz * parti + vec3(0.0, 0.5, 0.0) * vole * step(0.001, envol.w);");
  });

/** Panaches : des bouffées qui montent, s'élargissent et s'effacent. */
function vapeurs(list: Details["vapeurs"], light: Light): THREE.Mesh | null {
  if (!list.length) return null;
  const PUFFS = 7;
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  const at: number[] = [];
  const rang: number[] = [];
  list.forEach(([x, y, z, h], i) => {
    for (let k = 0; k < PUFFS; k++) at.push(x, z, -y, h), rang.push(k / PUFFS + i * 0.37);
  });
  quad.setAttribute("at", new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
  quad.setAttribute("rang", new THREE.InstancedBufferAttribute(new Float32Array(rang), 1));
  quad.instanceCount = rang.length;
  const mesh = new THREE.Mesh(quad, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: light.time },
    vertexShader: "attribute vec4 at; attribute float rang; uniform float uTime; varying vec2 vP; varying float vA; void main() { float t = fract(uTime * 0.16 + rang); vP = position.xy; vA = smoothstep(0.0, 0.15, t) * (1.0 - t); vec4 p = modelViewMatrix * vec4(at.xyz + vec3(sin(rang * 40.0 + t * 3.0) * 0.14 * t, at.w * t, cos(rang * 23.0 + t * 2.0) * 0.14 * t), 1.0); p.xy += position.xy * (0.10 + 0.34 * t); gl_Position = projectionMatrix * p; }",
    fragmentShader: "varying vec2 vP; varying float vA; void main() { float a = 1.0 - smoothstep(0.0, 1.0, length(vP)); gl_FragColor = vec4(0.82, 0.86, 0.88, a * a * vA * 0.34); }",
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  return mesh;
}

export interface DetailSet {
  group: THREE.Group;
  /** Cran bas : seulement les grandes pièces et les images, immobiles. */
  setLow(low: boolean): void;
}

/**
 * Les détails d'un lieu, à ajouter au groupe du lieu : il les libère avec lui. `solide` : matière des modèles du lieu,
 * partagée. Rien n'est bloquant : le fichier arrive quand il arrive.
 */
export function buildDetails(id: MapId, light: Light, solide: THREE.Material): DetailSet {
  const d = LIEUX[id];
  const group = new THREE.Group();
  const fins = new THREE.Group();
  group.add(fins);
  const vie = { value: 1 };
  let low = false;
  const apply = (): void => {
    vie.value = low || CALM.matches ? 0 : 1;
    fins.visible = !low;
    if (vapeur) vapeur.visible = vie.value > 0;
  };
  const vapeur = vapeurs(d.vapeurs, light);
  if (vapeur) group.add(vapeur);
  apply();
  const images = collages(d, light, vie);
  if (images) group.add(images);
  /** Le lieu a pu être quitté pendant le chargement. */
  const alive = (): boolean => {
    let o: THREE.Object3D = group;
    while (o.parent) o = o.parent;
    return (o as THREE.Scene).isScene === true;
  };
  if (Object.keys(d.pieces).length || d.mobiles.length)
    void loadModel(`theheist/details_${id}`).then(({ parts }) => {
      if (alive()) {
        const cases = new Map<string, Fonte>();
        const xs = Object.values(d.pieces).flatMap((l) => l.map((p) => p[0]));
        const ys = Object.values(d.pieces).flatMap((l) => l.map((p) => p[1]));
        const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs) + 0.01, Math.min(...ys), Math.max(...ys) + 0.01];
        for (const [name, poses] of Object.entries(d.pieces)) {
          const geo = parts.get(name);
          if (!geo) continue;
          const big = d.grandes.has(name);
          for (const p of poses) {
            const key = big ? `g${Math.floor(((p[0] - x0) / (x1 - x0)) * 3)}` : `f${Math.floor(((p[0] - x0) / (x1 - x0)) * d.coupe[0])}:${Math.floor(((p[1] - y0) / (y1 - y0)) * d.coupe[1])}`;
            let f = cases.get(key);
            if (!f) cases.set(key, (f = new Fonte()));
            f.add(geo, p);
          }
        }
        for (const [key, f] of cases) {
          const mesh = new THREE.Mesh(f.build(), solide);
          mesh.receiveShadow = true;
          (key[0] === "g" ? group : fins).add(mesh);
        }
        const bouge = new Fonte();
        for (const o of d.mobiles) {
          const geo = parts.get(o.piece);
          if (!geo) continue;
          pose(m, ...(o.at.slice(0, 4) as [number, number, number, number]));
          const piv = new THREE.Vector3(...(o.pivot ?? [0, 0, 0])).multiplyScalar(o.at[4] ?? 1).applyMatrix4(m);
          const axe = new THREE.Vector3(...(o.axe ?? [0, 0, 1])).transformDirection(m);
          const [ex, ey, ez, ed] = o.envol ?? [0, 0, 0, 0];
          bouge.add(geo, o.at, { pivot: piv.toArray(), axe: axe.toArray(), geste: [o.tourne ?? 0, o.balance?.[0] ?? 0, o.balance?.[1] ?? 0, o.phase ?? 0], envol: [ex, ez, -ey, ed] });
        }
        if (!bouge.empty) {
          const mesh = new THREE.Mesh(bouge.build(), mobileMaterial(light, vie));
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          group.add(mesh);
        }
      }
      for (const g of parts.values()) g.dispose();
    }).catch(() => {});
  return {
    group,
    setLow(v) {
      low = v;
      apply();
    },
  };
}
