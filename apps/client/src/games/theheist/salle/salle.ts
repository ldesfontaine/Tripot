/// <reference types="vite/client" />
import * as THREE from "three";
import { modelUrl } from "../../common/models/glb.js";
import { Sheets, type Painted, type Side } from "../../common/matter/sheets.js";
import rue from "../../common/matter/rue/rue.json";
import metro from "../../common/matter/metro/metro.json";
import casino from "../../common/matter/salle/salle.json";
import type { MapDef } from "@tripot/shared/theheist";
import { placeMaterial, type Light } from "../place.js";
import { AWAY, THIN, thinned, tile, type Cell, type Sight } from "../sight.js";
import { Cones } from "./cones.js";
import { WAGONS } from "../furnish.js";
import { crowns } from "./plan.js";

/*
 * Les lieux faits d'un seul tenant dans l'atelier. Le casino : la grande salle, tout ce qui l'entoure, leurs plafonds, les lustres. La rue : ses sols, ses murs
 * et ses commerces, ses toits. Une seule matière par lieu, quatre dessins au plus. Rien ici n'arrête personne : les volumes des règles restent ceux de maps.ts.
 */
interface Info {
  cote: number[];
  moyen: number[];
}
interface Lieu {
  /** Les douze feuilles, dans l'ordre de leurs couches. */
  names: readonly string[];
  infos: Record<string, Info>;
  /** Duvet des étoffes : elles s'éclaircissent de profil. */
  fuzz: Partial<Record<string, number>>;
  /** Fichiers, dans `models/` ; le premier porte le nom du lieu. */
  files: readonly string[];
  /** Milieu et demi-côtés (repère de l'image) du volume où la pénombre est plus claire ; demi-côté nul : `w`, de 0 à 1, sous les toits, et 1 à ciel ouvert ; négatif : `w` partout. */
  hall: readonly [number, number, number, number];
  /** Force de la pénombre sous un toit et dehors, part de gris dehors, éclat d'un sol sous une lampe (salle.glsl.ts). */
  air: readonly [number, number, number, number];
  /** Morceaux du premier fichier en plus des deux premiers (murs, toits), dans une seule des deux zones. */
  plus: { murs?: number; toits?: number; petite: boolean };
}
const URLS = import.meta.glob<string>("../../common/matter/{salle,rue,metro}/*.webp", { query: "?url", import: "default", eager: true });
const lieu = (infos: object, x: Omit<Lieu, "names" | "infos">): Lieu => ({ names: Object.keys(infos), infos: infos as Lieu["infos"], ...x });
const LIEUX: Partial<Record<MapDef["id"], Lieu>> = {
  casino: lieu(casino, { fuzz: { tapis: 0.25, velours: 0.9, damas: 0.25, jeu: 0.2 }, files: ["salle/casino", "salle/autour"], hall: [23, -18, 11.1, 10.1], air: [1, 1, 0, 1], plus: { petite: true } }),
  rue: lieu(rue, { fuzz: {}, files: ["rue/rue"], hall: [0, 0, 0, 0.3], air: [5, 7.2, 0.72, 1.7], plus: { murs: 2, toits: 3, petite: true } }),
  metro: lieu(metro, { fuzz: {}, files: ["metro/metro"], hall: [0, 0, -1, 0.8], air: [7.8, 7.8, 0.4, 1.15], plus: { murs: 2, petite: false } }),
};
/** Une feuille empruntée se trouve chez celui qui l'a peinte. */
export const painted = (id: MapDef["id"]): Painted => ({
  names: LIEUX[id]!.names,
  url: (n, side, grey) => [id === "casino" ? "salle" : id, "salle"].map((d) => URLS[`../../common/matter/${d}/${n}${grey ? "-g" : ""}-${side}.webp`]).find(Boolean)!,
});

interface Part {
  de: number;
  bas: number;
  tout: number;
}
interface Head {
  bufferViews: { byteOffset: number; byteLength: number }[];
  extras: { sommets: number; indices: number; bas: number[]; pas: number[]; parts: Part[] };
}

/** Le fichier de kit.py : sommets rangés champ par champ, puis les triangles, par secteur et du plus visible au plus fin. */
export function read(buf: ArrayBuffer): { geo: THREE.BufferGeometry; parts: Part[]; } {
  const d = new DataView(buf);
  if (d.getUint32(0, true) !== 0x46546c67) throw new Error("Salle illisible.");
  const n = d.getUint32(12, true);
  const { bufferViews: v, extras: x } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))) as Head;
  const at = (k: number): number => 28 + n + v[k]!.byteOffset;
  const count = x.sommets;
  const from = new Uint16Array(buf, at(0), count * 3);
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < pos.length; i++) pos[i] = x.bas[i % 3]! + from[i]! * x.pas[i % 3]!;
  const uv = Float32Array.from(new Uint16Array(buf, at(1), count * 2), (q) => q / 2047);
  const face = new Int8Array(buf, at(2), count * 4);
  const nor = new Int8Array(count * 4);
  // La feuille, et en seizièmes la part de lumière que le grand lustre donne là.
  const sheet = new Uint8Array(count * 4);
  for (let i = 0; i < count * 4; i++) i % 4 === 3 ? ((sheet[i - 3] = face[i]! & 15), (sheet[i - 2] = (face[i]! & 255) >> 4)) : (nor[i] = face[i]!);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(nor, 4), 3, 0, true));
  geo.setAttribute("aSheet", new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(sheet, 4), 2, 0, false));
  geo.setAttribute("aUv", new THREE.BufferAttribute(uv, 2));
  geo.setAttribute("aInk", new THREE.BufferAttribute(new Uint8Array(buf, at(3), count * 4), 4, true));
  geo.setAttribute("aCrown", new THREE.BufferAttribute(new Uint8Array(buf, at(4), count * 4), 4, true));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, at(5), x.indices), 1));
  return { geo, parts: x.parts };
}

/** Range un lieu dans le cache du navigateur pendant l'attente, sans gêner le reste : les modèles, puis les feuilles si l'on sait que c'est là qu'on jouera. */
export async function fetchSalle(id: MapDef["id"], side: Side | null): Promise<void> {
  const l = LIEUX[id];
  if (!l) return;
  const from = painted(id);
  const sheets = side ? l.names.flatMap((n) => [from.url(n, side, false), from.url(n, side, true)]) : [];
  for (const url of [...l.files.map((f) => modelUrl(f)), ...(id === "casino" ? [modelUrl("salle/lustre"), modelUrl("salle/caisse")] : id === "metro" ? [modelUrl("metro/rame")] : []), ...sheets]) await fetch(url, { priority: "low" } as RequestInit).then((r) => r.arrayBuffer()).catch(() => {});
}

/** La lampe posée sur chaque kiosque de la rue, dans l'ordre de maps.ts. */
export const kiosksOf = (def: MapDef): number[] => {
  const on = def.solids.filter((s) => s.look === "kiosque").map((s) => def.lamps.findIndex((l) => Math.abs(l.x - s.x) < s.hw && Math.abs(l.y - s.y) < s.hd));
  return [on[0] ?? 0, on[1] ?? 0].map((i) => Math.max(0, i));
};

/** Secteurs du haut de la salle : la frise et les lustres, puis le plafond. */
const CEILING = 5;

export class Salle {
  readonly group = new THREE.Group();
  /** Le plafond : retiré pour le survol. */
  readonly roof = new THREE.Group();
  /**
   * Le grand lustre, à part : il peut tomber (lustre.ts le déplace, et le trouve par ce nom, posé directement dans le lieu). Origine : sa pointe.
   */
  crown: THREE.InstancedMesh | null = null;
  /** Les cinq autres, qui ne bougent pas, et leur version de loin : à confier à `Sight.adopt`. */
  others: THREE.InstancedMesh[] = [];
  /** La rame du métro. */
  train: THREE.InstancedMesh | null = null;
  /** Le meuble de chaque vitrine du casino, sans ce qu'il porte (gear.ts). */
  counters: THREE.InstancedMesh | null = null;
  private counterParts: Part | null = null;
  private crownParts: Part | null = null;
  readonly sheets: Sheets;
  /** À confier à `Sight.tiles`, qui n'envoie que ce qui se voit. */
  blocks: { mesh: THREE.Mesh; source: Uint32Array; cells: Cell[] }[] = [];
  private readonly mat: THREE.Material;
  /** Force des lustres à l'image, réglée à l'œil ; la vraie mesure, en watts, n'a pas de sens ici. */
  private readonly top = { value: 2 };
  /** Sous les lampes du casino seulement : dehors, la nuit a déjà les siens. */
  private readonly cones: Cones | null;
  private low = false;
  private gone = false;

  private readonly def: Light["def"];

  constructor(private readonly renderer: THREE.WebGLRenderer, light: Light) {
    this.def = light.def;
    const l = LIEUX[light.def.id]!;
    this.sheets = new Sheets(renderer, painted(light.def.id));
    this.cones = light.def.id === "casino" ? new Cones(light.def, light.uniforms) : null;
    const mean = l.names.map((n) => new THREE.Vector4(...(l.infos[n]!.moyen as [number, number, number]), l.fuzz[n] ?? 0));
    const side = l.names.map((n) => new THREE.Vector2(...(l.infos[n]!.cote as [number, number])));
    this.mat = placeMaterial(light, { salle: { uSalleC: this.sheets.paint, uSalleR: this.sheets.relief, uSalleG: this.sheets.grain, uSalleMean: { value: mean }, uSalleSide: { value: side }, uSalleTop: this.top, uSalleHall: { value: new THREE.Vector4(...l.hall) }, uSalleAir: { value: new THREE.Vector4(...l.air) }, uSalleRame: { value: light.def.own?.kind === "phares" ? light.def.own.lamps[0]! : -1 }, uSalleKiosque: { value: kiosksOf(light.def) } } });
  }

  /** Poussière sous les lampes : la sonde de reflets ne doit pas la voir. */
  get haze(): THREE.Mesh | undefined {
    return this.cones?.mesh;
  }

  /** Charge la salle et la compile hors de l'image ; rend vrai quand elle peut remplacer l'ancienne. */
  async load(scene: THREE.Scene, camera: THREE.Camera, side: Side): Promise<boolean> {
    const file = (name: string): Promise<ArrayBuffer> => fetch(modelUrl(name)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${name} : ${r.status}`))));
    const { id, small } = this.def;
    const [bufs] = await Promise.all([Promise.all(LIEUX[id]!.files.map(file)), this.sheets.load(side)]);
    const one = id === "casino" ? await file("salle/lustre") : id === "metro" ? await file("metro/rame") : null;
    const stand = id === "casino" ? await file("salle/caisse") : null;
    if (this.gone) return false;
    const built = bufs.map(read);
    const { plus } = LIEUX[id]!;
    const extra = (i?: number): number[] => (i !== undefined && plus.petite === small ? [i] : []);
    // Les plafonds et les toits à part : on les retire pour le survol. `Sight` ne garde que les carreaux visibles.
    const [first, second] = [built[0]!, built[1]];
    const split: [string, ReturnType<typeof read>, Part[]][] = second
      ? [["salle", first, first.parts.filter((_, i) => i !== CEILING)], ["salle plafond", first, [first.parts[CEILING]!]], ["autour", second, second.parts.slice(0, 1)], ["autour plafond", second, second.parts.slice(1)]]
      // Rue et métro : les murs, les toits, puis ce qu'une seule des deux zones a en plus.
      : [[id, first, [0, ...extra(plus.murs)].map((i) => first.parts[i]!)], [`${id} plafond`, first, [1, ...extra(plus.toits)].map((i) => first.parts[i]!)]];
    this.blocks = split.map(([name, { geo }, some]) => {
      const g = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
      const { source, cells } = tile(geo.getAttribute("position") as THREE.BufferAttribute, geo.index!.array, some, name.endsWith("plafond") ? 5.5 : 4, 3.5);
      g.setIndex(new THREE.BufferAttribute(source, 1));
      const mesh = new THREE.Mesh(g, this.mat);
      mesh.name = name;
      mesh.matrixAutoUpdate = false;
      (name.endsWith("plafond") ? this.roof : this.group).add(mesh);
      return { mesh, source, cells };
    });
    if (this.cones) this.group.add(this.cones.mesh);
    if (one) id === "metro" ? this.couple(read(one)) : this.hang(read(one));
    if (stand) this.serve(read(stand));
    this.setLow(this.low);
    await Promise.all([this.group, this.roof, ...(this.crown ? [this.crown, ...this.others] : []), ...(this.train ? [this.train] : []), ...(this.counters ? [this.counters] : [])].map((o) => this.renderer.compileAsync(o, camera, scene)));
    return !this.gone;
  }

  /** Les trois voitures de la rame, à leur place à quai : `place` les fait rouler. */
  private couple(car: ReturnType<typeof read>): void {
    this.crownParts = car.parts[0]!;
    const m = (this.train = new THREE.InstancedMesh(car.geo, this.mat, WAGONS.length));
    WAGONS.forEach((p, i) => m.setMatrixAt(i, new THREE.Matrix4().setPosition(p.x, 0, -p.y)));
    m.name = "rame";
    m.computeBoundingSphere();
  }

  /** Les six lustres du casino. */
  private hang(hung: ReturnType<typeof read>): void {
    this.crownParts = hung.parts[0]!;
    const places = crowns(this.def.id);
    const hang = (some: typeof places, name: string): THREE.InstancedMesh => {
      const m = new THREE.InstancedMesh(hung.geo, this.mat, some.length);
      some.forEach(([x, y, z, k], i) => m.setMatrixAt(i, new THREE.Matrix4().makeScale(k, k, k).setPosition(x, z, -y)));
      m.name = name;
      return m;
    };
    const crown = (this.crown = hang(places.slice(0, 1), "lustre"));
    const others = hang(places.slice(1), "lustres");
    const away = hang(places.slice(1), "lustres au loin");
    away.geometry = thinned(hung.geo, this.crownParts.bas);
    this.others = [others, away];
    // Il peut tomber : sa sphère va de la chaîne jusqu'au sol.
    const [x, y, z, k] = places[0]!;
    crown.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, z / 2 + k, -y), z / 2 + 2 * k);
  }

  private serve(stand: ReturnType<typeof read>): void {
    this.counterParts = stand.parts[0]!;
    const { pool } = this.def;
    const m = (this.counters = new THREE.InstancedMesh(stand.geo, this.mat, pool.length));
    // Sa façade regarde les y négatifs ; celle d'une vitrine, sa direction.
    pool.forEach((l, i) => m.setMatrixAt(i, new THREE.Matrix4().makeRotationY(l.dir + Math.PI / 2).setPosition(l.x, l.z, -l.y)));
    m.name = "caisses";
    m.computeBoundingSphere();
  }

  setLow(low: boolean): void {
    this.low = low;
    this.cones?.raw(low);
    const one = this.crown ?? this.train;
    if (one && this.crownParts) one.geometry.setDrawRange(0, low ? this.crownParts.bas : this.crownParts.tout);
    if (this.counters && this.counterParts) this.counters.geometry.setDrawRange(0, low ? this.counterParts.bas : this.counterParts.tout);
  }

  /** Remet à `Sight` ce qu'il doit trier. */
  entrust(sight: Sight): void {
    for (const b of this.blocks) sight.tiles(b.mesh, b.source, b.cells);
    const [near, away] = this.others;
    const far = THIN[AWAY]![0];
    if (near && away) sight.adopt(near, [0, far]), sight.adopt(away, [far, Infinity]);
  }

  dispose(): void {
    this.gone = true;
    this.sheets.dispose();
    this.mat.dispose();
    this.cones?.dispose();
    this.crown?.geometry.dispose();
    this.crown?.dispose();
    this.train?.geometry.dispose();
    this.train?.dispose();
    this.counters?.geometry.dispose();
    this.counters?.dispose();
    for (const m of this.others) m.dispose();
    this.others[1]?.geometry.dispose();
    for (const b of this.blocks) b.mesh.geometry.dispose();
  }
}
