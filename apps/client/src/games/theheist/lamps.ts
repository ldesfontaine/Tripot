import * as THREE from "three";
import { POSTS, type MapDef, type Scene, type Space } from "@tripot/shared/theheist";
import { assemble, box, rod } from "../common/three/shapes.js";
import { Batch, model, part, pose } from "./objects.js";

/*
 * Les lampes qu'on peut casser, chacune là où les règles la placent : ce qu'on vise est ce qu'on touche. Entière, elle
 * brille avec la lumière du lieu ; cassée, elle change de modèle et laisse ses éclats par terre. Les autres sources
 * (sorties, veilleuses, vitrines) sont dessinées avec le décor.
 */

export const lampModels = (): string[] => ["lampe_rue", "lampe_casino", "lampe_metro", "equipement"];
/** Ses éclats seuls le disent : la tête du lampadaire fait partie de son poteau. */
const onPost = (def: MapDef, x: number, y: number): boolean => def.id === "rue" && POSTS.some(([px, py]) => px === x && py === y);

const m = new THREE.Matrix4();
const flat = (g: THREE.BufferGeometry): THREE.BufferGeometry => (g.index ? g.toNonIndexed() : g);
/** Formes simples de la même taille, tant que le modèle n'est pas là. */
const PLAIN = { rue: [0.26, 0.4, 0.26], casino: [0.6, 0.2, 0.6], metro: [3, 0.16, 0.24] } as const;
const METAL = { rue: 0x2e3237, casino: 0xb68b40, metro: 0x596673 } as const;

export class Lamps {
  readonly group = new THREE.Group();
  private readonly whole: Batch;
  private readonly smashed: Batch;
  private readonly shards: Batch;
  private readonly places: ({ hung: THREE.Matrix4 | null; below: THREE.Matrix4 } | null)[];
  /** Dernier état montré, un caractère par lampe. */
  private readonly shown: Int8Array;
  private gone = false;

  constructor(def: MapDef, space: Space, material: THREE.Material) {
    const n = def.lamps.length;
    const [w, h, d] = PLAIN[def.id];
    const add = (g: THREE.BufferGeometry): Batch => {
      const b = new Batch(assemble([flat(g)]), material, n);
      this.group.add(b.mesh);
      return b;
    };
    this.whole = add(part(box(w, h, d, 0.02), 0xffe6b8, [0, h / 2, 0], 1));
    this.smashed = add(part(box(w, h, d, 0.02), 0x3a3b40, [0, h / 2, 0]));
    this.shards = add(part(box(0.5, 0.02, 0.4, 0.005), 0xb9c4c8, [0, 0.012, 0]));
    this.shown = new Int8Array(n).fill(-1);

    const ties: THREE.BufferGeometry[] = [];
    const wire = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): void => {
      const [from, to] = [new THREE.Vector3(ax, az, -ay), new THREE.Vector3(bx, bz, -by)];
      const g = rod(0.014, from.distanceTo(to), 5).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
      ties.push(flat(part(g, METAL[def.id], [(ax + bx) / 2, (az + bz) / 2, -(ay + by) / 2])));
    };
    this.places = def.lamps.map((l) => {
      if (l.solid) return null;
      const ground = space.groundAt(l.x, l.y, l.z - 0.4, 0.1);
      const below = pose(new THREE.Matrix4(), l.x, l.y, ground + 0.01, l.x * 3 + l.y);
      if (onPost(def, l.x, l.y)) return { hung: null, below };
      const top = l.z + h;
      const up = Math.min(def.ceiling, l.z + space.ray(l.x, l.y, l.z, l.x, l.y, l.z + 6, false));
      const reach = (dx: number, dy: number): number => space.ray(l.x, l.y, l.z + 0.2, l.x + dx * 9, l.y + dy * 9, l.z + 0.2, false);
      const [e, o, nn, s] = [reach(1, 0), reach(-1, 0), reach(0, 1), reach(0, -1)];
      if (up - l.z < 5.5) {
        // Sous un plafond : une tige, deux pour une rampe.
        if (up > top) for (const k of def.id === "metro" ? [-1.1, 1.1] : [0]) wire(l.x + k, l.y, top - 0.04, l.x + k, l.y, up);
        return { hung: pose(new THREE.Matrix4(), l.x, l.y, l.z, -Math.PI / 2), below };
      }
      // Dehors : suspendue à un câble tendu d'un mur à l'autre, du plus court côté.
      const across = nn + s < e + o;
      const [a, b] = across ? [nn, s] : [e, o];
      const [dx, dy] = across ? [0, 1] : [1, 0];
      wire(l.x, l.y, top, l.x + dx * a, l.y + dy * a, top + 0.35);
      wire(l.x, l.y, top, l.x - dx * b, l.y - dy * b, top + 0.35);
      return { hung: pose(new THREE.Matrix4(), l.x, l.y, l.z, across ? 0 : Math.PI / 2), below };
    });
    if (ties.length) this.group.add(new THREE.Mesh(assemble(ties), material));

    const dress = async (file: string, into: readonly (readonly [Batch, string])[]): Promise<void> => {
      const parts = await model(file);
      for (const [b, node] of into) {
        const geo = parts?.get(node);
        if (!geo) continue;
        if (this.gone) geo.dispose();
        else b.mesh.geometry.dispose(), (b.mesh.geometry = geo);
      }
    };
    void dress(`lampe_${def.id}`, [[this.whole, "entiere"], [this.smashed, "cassee"]]);
    void dress("equipement", [[this.shards, "lampe_sol"]]);
  }

  /** Rien à refaire tant qu'aucune lampe ne casse. */
  frame(s: Scene): void {
    let changed = false;
    for (let i = 0; i < this.shown.length; i++) if (this.shown[i] !== s.broken[i]) (this.shown[i] = s.broken[i]!), (changed = true);
    if (!changed) return;
    for (const b of [this.whole, this.smashed, this.shards]) b.n = 0;
    this.places.forEach((p, i) => {
      if (!p) return;
      const out = this.shown[i] === 1;
      if (p.hung) (out ? this.smashed : this.whole).add(m.copy(p.hung));
      if (out) this.shards.add(p.below);
    });
    for (const b of [this.whole, this.smashed, this.shards]) b.end();
  }

  dispose(): void {
    this.gone = true;
    for (const o of this.group.children as THREE.Mesh[]) o.geometry.dispose(), o instanceof THREE.InstancedMesh && o.dispose();
  }
}
