import * as THREE from "three";
import { PROPS, type MapDef, type Solid, type Torch } from "@tripot/shared/theheist";
import { dressMaterial, type SkinSource } from "../../common/models/material.js";
import { TORCHES } from "./shader.js";

/*
 * Les ombres des torches. Une seule carte de profondeur, un carré par torche, refaite à chaque image : la main bouge
 * toujours. Pour que ce soit donné, on n'y redessine pas la scène :
 *  - le décor est un seul maillage, fait des volumes mêmes des règles. On en garde les faces arrière : ce qui est modelé à
 *    l'intérieur d'un volume reste éclairé, ce qui est derrière est à l'ombre, comme pour les règles ;
 *  - des objets et des personnages, seulement ceux qui sont dans le cône.
 */

/** Premier mur qui compte, et premier corps : la lampe part des yeux du porteur, il ne se fait pas d'ombre à lui-même. */
const NEAR = 0.28;
const BODY_NEAR = 0.95;
const MOST = 48;
const PEOPLE = 10;

type Figs = SkinSource & { group: THREE.Group };

/** Volumes du décor, à plat : douze triangles par boîte. */
function volumes(solids: readonly Solid[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]): void => void pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  /** `tops` : hauteur aux quatre coins, sud-ouest, sud-est, nord-est, nord-ouest. */
  const box = (x0: number, y0: number, x1: number, y1: number, z0: number, tops: readonly [number, number, number, number]): void => {
    const at = (x: number, y: number, z: number): number[] => [x, z, -y];
    const lo = [at(x0, y0, z0), at(x1, y0, z0), at(x1, y1, z0), at(x0, y1, z0)] as const;
    const hi = [at(x0, y0, tops[0]), at(x1, y0, tops[1]), at(x1, y1, tops[2]), at(x0, y1, tops[3])] as const;
    quad(hi[0], hi[1], hi[2], hi[3]);
    quad(lo[3], lo[2], lo[1], lo[0]);
    for (let k = 0; k < 4; k++) quad(lo[k]!, lo[(k + 1) % 4]!, hi[(k + 1) % 4]!, hi[k]!);
  };
  const plain = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number): void => box(x0, y0, x1, y1, z0, [z1, z1, z1, z1]);
  for (const s of solids) {
    const [x0, x1, y0, y1] = [s.x - s.hw, s.x + s.hw, s.y - s.hd, s.y + s.hd];
    if (s.ramp) {
      const [a, b] = [s.z0 + 0.01, s.z1];
      box(x0, y0, x1, y1, s.z0, s.ramp === 1 ? [a, b, b, a] : s.ramp === 2 ? [a, a, b, b] : s.ramp === 3 ? [b, a, a, b] : [b, b, a, a]);
    } else if (s.look === "roulette" || s.look === "tapis") {
      // Une table : un plateau, un pied. La lumière passe dessous.
      plain(x0, y0, x1, y1, s.z1 - 0.16, s.z1);
      plain(s.x - s.hw * 0.3, s.y - s.hd * 0.3, s.x + s.hw * 0.3, s.y + s.hd * 0.3, s.z0, s.z1 - 0.1);
    } else if (!s.clear) plain(x0, y0, x1, y1, s.z0, s.z1); // vitres et balustrades laissent passer, comme pour les règles
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(pos), 3));
  return g;
}

interface Bodies {
  /** Maillage d'où viennent places et poses, et le même en léger. */
  src: THREE.InstancedMesh;
  mesh: THREE.InstancedMesh;
  row: THREE.InstancedBufferAttribute;
  shape: Outline;
}
/** Ce qu'une torche voit : sa scène à elle, pour que rien ne se réécrive d'une torche à l'autre. */
interface View {
  scene: THREE.Scene;
  eye: THREE.PerspectiveCamera;
  train: THREE.Mesh;
  /** Portes, grilles et volets fermés. */
  leaves: THREE.InstancedMesh;
  things: THREE.InstancedMesh[];
  bodies: Bodies[];
}

export class TorchMaps {
  readonly map: THREE.WebGLRenderTarget;
  readonly mats = Array.from({ length: TORCHES }, () => new THREE.Matrix4());
  private readonly views: View[];
  private readonly walls = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.BackSide });
  private readonly plain = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4 });
  private readonly place: THREE.BufferGeometry;
  private readonly cars: THREE.BufferGeometry;
  /** Formes simples des objets, au cran bas : une boîte, un cylindre. */
  private readonly crate = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  private readonly drum = new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0);
  private shapes: readonly { mesh: THREE.InstancedMesh }[] = [];
  private skin: THREE.Material | null = null;
  private side = 512;
  private light = false;
  /** Passages fermés, comme des caisses. Au cran bas, ils partent dans le même dessin qu'elles. */
  private closed: THREE.Matrix4[] = [];
  /** Largeur de la carte, pour un cône de 1. */
  wide = 1.06;
  private readonly to = new THREE.Vector3();
  /** Objets de cette image, avant tri : modèle, place. */
  private readonly kinds = new Int16Array(160);
  private readonly poses = new Float32Array(160 * 16);
  private count = 0;
  private readonly m = new THREE.Matrix4();
  private readonly size = new THREE.Matrix4();
  /** La rame, à suivre quand elle est là. */
  rame: THREE.Object3D | null = null;

  constructor(def: MapDef, train: readonly Solid[]) {
    this.place = volumes(def.solids);
    this.cars = volumes(train);
    const depth = new THREE.DepthTexture(this.side * TORCHES, this.side, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.magFilter = depth.minFilter = THREE.LinearFilter;
    this.map = new THREE.WebGLRenderTarget(this.side * TORCHES, this.side, { depthTexture: depth, format: THREE.RedFormat, generateMipmaps: false });
    this.map.scissorTest = true;
    this.views = Array.from({ length: TORCHES }, () => {
      const scene = new THREE.Scene();
      const train = new THREE.Mesh(this.cars, this.walls);
      train.visible = false;
      const leaves = new THREE.InstancedMesh(this.crate, this.walls, Math.max(1, def.gates.length));
      leaves.count = 0;
      leaves.frustumCulled = false;
      scene.add(new THREE.Mesh(this.place, this.walls), train, leaves);
      return { scene, eye: new THREE.PerspectiveCamera(30, 1, NEAR, 20), train, leaves, things: [], bodies: [] };
    });
  }

  /** Ce qui est fermé en ce moment. À appeler quand un passage change. */
  shut(leaves: readonly Solid[]): void {
    this.closed = leaves.map((s) => new THREE.Matrix4().makeScale(s.hw * 2, s.z1 - s.z0, s.hd * 2).setPosition(s.x, s.z0, -s.y));
    for (const { leaves: mesh } of this.views) {
      leaves.forEach((s, i) => mesh.setMatrixAt(i, this.m.makeScale(s.hw * 2, s.z1 - s.z0, s.hd * 2).setPosition(s.x, s.z0, -s.y)));
      mesh.count = leaves.length;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  get texture(): THREE.DepthTexture {
    return this.map.depthTexture!;
  }
  /** Côté d'une carte, et objets simplifiés, selon le cran. */
  detail(side: number, light: boolean): void {
    if (side !== this.side) (this.side = side), this.map.setSize(side * TORCHES, side);
    if (light !== this.light) (this.light = light), this.shape(), this.outlines();
  }

  /** Les modèles d'objets, dans l'ordre de PROPS. */
  props(shapes: readonly { mesh: THREE.InstancedMesh }[]): void {
    this.shapes = shapes;
    this.shape();
  }
  private shape(): void {
    for (const v of this.views) {
      for (const o of v.things) v.scene.remove(o), o.dispose();
      const make = (g: THREE.BufferGeometry, mat: THREE.Material): THREE.InstancedMesh => {
        const o = new THREE.InstancedMesh(g, mat, MOST);
        o.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        o.frustumCulled = false;
        v.scene.add(o);
        return o;
      };
      v.things = this.light ? [make(this.crate, this.walls), make(this.drum, this.walls)] : this.shapes.map((s) => make(s.mesh.geometry, this.plain));
    }
  }

  /** Au cran bas, une silhouette de carte d'ombres se contente du quart des triangles. */
  private outlines(): void {
    for (const v of this.views) for (const b of v.bodies) b.mesh.geometry.setIndex(this.light ? b.shape.thin : b.shape.full);
  }

  bodies(figures: Figs): void {
    this.skin?.dispose();
    const mat = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4 });
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vAway;").replace("#include <project_vertex>", "#include <project_vertex>\nvAway = length(mvPosition.xyz);");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vAway;").replace("#include <clipping_planes_fragment>", `if (vAway < ${BODY_NEAR}) discard;`);
    };
    mat.customProgramCacheKey = () => "torche";
    this.skin = dressMaterial(mat, { skin: figures, paint: false });
    const shapes = new Map<THREE.BufferGeometry, Outline>();
    for (const v of this.views) {
      for (const b of v.bodies) v.scene.remove(b.mesh), b.mesh.dispose();
      v.bodies = slim(figures).map(([src, geo]) => {
        const { mesh, row } = copy(geo, this.skin!, PEOPLE);
        v.scene.add(mesh);
        let shape = shapes.get(geo);
        if (!shape) shapes.set(geo, (shape = outline(geo)));
        return { src, mesh, row, shape };
      });
    }
    this.outlines();
  }

  /** Un objet de cette image, hors champ compris. */
  cast(k: number, at: THREE.Matrix4): void {
    if (this.count >= this.kinds.length) return;
    this.kinds[this.count] = k;
    at.toArray(this.poses, this.count++ * 16);
  }
  /** L'image est faite : la suivante redonne ses objets. */
  done(): void {
    this.count = 0;
  }

  /** Pointe la carte d'une torche. Place et direction dans le repère de l'image. */
  aim(i: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, cos: number, range: number): void {
    const c = this.views[i]!.eye;
    c.position.set(x, y, z);
    c.up.set(0, Math.abs(dy) > 0.95 ? 0 : 1, Math.abs(dy) > 0.95 ? 1 : 0);
    c.lookAt(this.to.set(x + dx, y + dy, z + dz));
    // Un rien plus large que le cône : le bord doux ne touche jamais le bord de la carte.
    c.fov = Math.min(150, ((2 * Math.acos(cos) * 180) / Math.PI) * this.wide + 1);
    c.far = range;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    const m = this.mats[i]!.set(0.5 / TORCHES, 0, 0, (i + 0.5) / TORCHES, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    m.multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
  }

  /** Dessine la carte d'une torche déjà pointée. */
  draw(renderer: THREE.WebGLRenderer, i: number, t: Torch): void {
    const { side, map } = this;
    const v = this.views[i]!;
    this.fill(v, t);
    v.train.visible = !!this.rame?.visible;
    if (this.rame) v.train.position.x = this.rame.position.x;
    const was = renderer.getRenderTarget();
    map.viewport.set(i * side, 0, side, side);
    map.scissor.set(i * side, 0, side, side);
    renderer.setRenderTarget(map);
    renderer.render(v.scene, v.eye);
    renderer.setRenderTarget(was);
  }

  /** Objets et personnages du cône. */
  private fill(v: View, t: Torch): void {
    for (const o of v.things) o.count = 0;
    for (let n = 0; n < this.count; n++) {
      const k = this.kinds[n]!;
      const p = PROPS[k]!;
      const o = n * 16;
      if (!within(t, this.poses[o + 12]!, -this.poses[o + 14]!, this.poses[o + 13]! + p.h / 2, Math.max(p.hw, p.hd, p.h / 2))) continue;
      const to = v.things[this.light ? (p.round ? 1 : 0) : k];
      if (!to || to.count >= MOST) continue;
      this.m.fromArray(this.poses, o);
      // Un peu plus petit que l'objet : la forme simple ne dépasse pas de lui.
      if (this.light) this.m.multiply(this.size.makeScale(p.round ? p.hw * 0.92 : p.hw * 1.84, p.h * 0.96, p.round ? p.hw * 0.92 : p.hd * 1.84));
      else if (to.geometry !== this.shapes[k]!.mesh.geometry) to.geometry = this.shapes[k]!.mesh.geometry;
      to.setMatrixAt(to.count++, this.m);
    }
    v.leaves.visible = !this.light && v.leaves.count > 0;
    if (this.light) for (const c of this.closed) if (v.things[0]!.count < MOST) v.things[0]!.setMatrixAt(v.things[0]!.count++, c);
    for (const o of v.things) {
      o.visible = o.count > 0;
      if (o.visible) o.instanceMatrix.needsUpdate = true;
    }
    for (const b of v.bodies) {
      let n = 0;
      const from = b.src.instanceMatrix.array as Float32Array;
      const rows = b.src.geometry.getAttribute("row")!.array as Float32Array;
      for (let i = 0; i < b.src.count && n < PEOPLE; i++) {
        const o = i * 16;
        // Un corps à moitié apparu ne porte pas encore d'ombre franche.
        if (rows[i]! % 1 < 0.5 || !within(t, from[o + 12]!, -from[o + 14]!, from[o + 13]! + 0.9, 1)) continue;
        b.mesh.setMatrixAt(n, this.m.fromArray(from, o));
        b.row.setX(n++, Math.floor(rows[i]!));
      }
      b.mesh.count = n;
      b.mesh.visible = n > 0;
      if (n) b.mesh.instanceMatrix.needsUpdate = b.row.needsUpdate = true;
    }
  }

  dispose(): void {
    this.map.dispose();
    this.texture.dispose();
    for (const v of this.views) for (const o of [v.leaves, ...v.things, ...v.bodies.map((b) => b.mesh)]) o.dispose();
    for (const o of [this.place, this.cars, this.crate, this.drum, this.walls, this.plain, this.skin]) o?.dispose();
  }
}

/** Une boule de rayon `r` touche-t-elle le cône de cette torche ? */
export function within(t: Torch, x: number, y: number, z: number, r: number): boolean {
  const [dx, dy, dz] = [x - t.x, y - t.y, z - t.z];
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (d < r + 0.2) return true;
  if (d > t.range + r) return false;
  const cp = Math.cos(t.pitch);
  const c = (dx * Math.cos(t.yaw) * cp + dy * Math.sin(t.yaw) * cp + dz * Math.sin(t.pitch)) / d;
  return c > t.cos - r / d;
}

/** Les corps d'une troupe, chacun avec sa silhouette légère ; ni armes ni accessoires. Celle des corps réalistes (`_ombre`) porte déjà l'arme. */
export function slim(figures: Figs): [src: THREE.InstancedMesh, geo: THREE.BufferGeometry][] {
  const all = figures.group.children as THREE.InstancedMesh[];
  const named = new Map(all.map((o) => [o.name, o]));
  const own = all.some((o) => o.name.endsWith("_ombre"));
  return all.flatMap((o): [THREE.InstancedMesh, THREE.BufferGeometry][] => {
    if (own) {
      const shade = o.name.endsWith("_ombre") ? undefined : named.get(`${o.name.replace(/^arme:|_(haut|bas)$/g, "")}_ombre`);
      return shade ? [[o, shade.geometry]] : [];
    }
    // Un corps et son arme d'un seul tenant (people.ts) : l'ombre reste celle du corps.
    const id = o.name.replace(/^arme:|_haut$/g, "");
    const low = named.get(id.endsWith("_bas") ? id : `${id}_bas`);
    return low ? [[o, low.geometry]] : [];
  });
}
/**
 * Les triangles d'une silhouette, bien moins nombreux : les sommets d'une même case, tenus par le même os, n'en font plus qu'un. Pour une ombre seulement :
 * les sommets restent les mêmes, seule la liste change.
 */
export function thinned(geo: THREE.BufferGeometry, cell = 0.045): THREE.BufferAttribute {
  const p = geo.getAttribute("position")!;
  const bone = geo.getAttribute("skinIndex");
  const first = new Map<string, number>();
  const to = Uint32Array.from({ length: p.count }, (_, i) => {
    const key = `${Math.round(p.getX(i) / cell)};${Math.round(p.getY(i) / cell)};${Math.round(p.getZ(i) / cell)};${bone ? bone.getX(i) : 0}`;
    const f = first.get(key);
    return f ?? (first.set(key, i), i);
  });
  const n = geo.index ? geo.index.count : p.count;
  const out: number[] = [];
  const done = new Set<string>();
  for (let i = 0; i + 2 < n; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => to[geo.index ? geo.index.getX(i + k) : i + k]!) as [number, number, number];
    if (a === b || b === c || a === c) continue;
    const key = [a, b, c].sort((x, y) => x - y).join();
    if (!done.has(key)) done.add(key), out.push(a, b, c);
  }
  return new THREE.BufferAttribute(p.count < 65536 ? Uint16Array.from(out) : Uint32Array.from(out), 1);
}
/** Les deux listes d'une silhouette, selon le cran. */
export interface Outline {
  full: THREE.BufferAttribute | null;
  thin: THREE.BufferAttribute;
}
export const outline = (geo: THREE.BufferGeometry): Outline => ({ full: geo.index, thin: thinned(geo) });

/** Un autre tirage du même maillage à squelette, avec ses propres places. */
export function copy(src: THREE.BufferGeometry, mat: THREE.Material, most: number, more: readonly string[] = []): { mesh: THREE.InstancedMesh; row: THREE.InstancedBufferAttribute; own: Record<string, THREE.InstancedBufferAttribute> } {
  const geo = new THREE.BufferGeometry();
  for (const n of ["position", "skinIndex", "skinWeight"]) geo.setAttribute(n, src.getAttribute(n)!);
  geo.setIndex(src.index);
  const row = new THREE.InstancedBufferAttribute(new Float32Array(most), 1);
  geo.setAttribute("row", row);
  const own: Record<string, THREE.InstancedBufferAttribute> = {};
  for (const n of more) geo.setAttribute(n, (own[n] = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4)));
  const mesh = new THREE.InstancedMesh(geo, mat, most);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return { mesh, row, own };
}
