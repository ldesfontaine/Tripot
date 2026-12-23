import * as THREE from "three";
import { PROPS } from "@tripot/shared/theheist";
import { kindOf, kindOfPaint } from "../common/matter/kinds.js";
import { loadModel } from "../common/models/glb.js";
import { dressMaterial } from "../common/models/material.js";
import { assemble, ball, box, paint, rod } from "../common/three/shapes.js";
import { placeMaterial, type Light } from "./place.js";

/*
 * Les objets, vrais ou faux : un voleur déguisé passe par ici comme le décor, même maillage, même
 * matière, même ombre. Un modèle de l'atelier s'il est livré, sinon des formes simples de la même taille.
 */

/** Lit un modèle, ou rien : un modèle absent ne doit jamais empêcher de jouer. */
export async function model(id: string): Promise<Map<string, THREE.BufferGeometry> | null> {
  try {
    return (await loadModel(`theheist/${id}`)).parts;
  } catch {
    return null;
  }
}

type G = THREE.BufferGeometry;
const tone = new THREE.Color();
/** Ajoute lueur et teinte à une pièce peinte, comme en portent les modèles. */
export function part(g: G, color: number, at: [number, number, number] = [0, 0, 0], glow = 0): G {
  const out = paint(g, color, at);
  const n = out.attributes.position!.count;
  out.setAttribute("glow", new THREE.BufferAttribute(new Float32Array(n).fill(glow), 1));
  out.setAttribute("tint", new THREE.BufferAttribute(new Float32Array(n), 1));
  tone.setHex(color);
  out.setAttribute("kind", new THREE.BufferAttribute(new Float32Array(n).fill(kindOf(glow > 0 ? "lueur" : kindOfPaint(tone.r, tone.g, tone.b), 1)), 1));
  return out;
}
const b3 = (w: number, h: number, d: number, r?: number): G => box(w, h, d, r);

/** Formes simples : largeur sur X, avant sur +Z. */
const SHAPES: Record<string, () => G[]> = {
  plante: () => [part(rod(0.2, 0.36, 14, 0.27), 0xa85d44, [0, 0.18, 0]), part(ball(0.3, 12), 0x4f7a4a, [0, 0.72, 0]), part(ball(0.2, 10), 0x5e8c54, [0.08, 0.95, 0.05])],
  carton: () => [part(b3(0.5, 0.4, 0.4, 0.01), 0xb98d5c, [0, 0.2, 0]), part(b3(0.07, 0.402, 0.402, 0.005), 0xd8bd93, [0, 0.2, 0])],
  tabouret: () => [part(rod(0.2, 0.07, 18), 0x8c3f34, [0, 0.715, 0]), part(rod(0.03, 0.68, 8), 0x6f7479, [0, 0.34, 0]), part(rod(0.18, 0.03, 18), 0x6f7479, [0, 0.015, 0])],
  boissons: () => [part(b3(1, 1.9, 0.76, 0.03), 0xa83a32, [0, 0.95, -0.02]), part(b3(0.6, 1.2, 0.04, 0.01), 0xf0ead8, [-0.12, 1.15, 0.37], 0.7), part(b3(0.18, 0.5, 0.04, 0.01), 0x2a2d31, [0.34, 1.2, 0.37]), part(b3(0.7, 0.22, 0.05, 0.01), 0x1f2226, [0, 0.28, 0.37])],
  extincteur: () => [part(rod(0.11, 0.42, 14), 0xc0352b, [0, 0.21, 0]), part(ball(0.108, 12), 0xc0352b, [0, 0.42, 0]), part(b3(0.05, 0.08, 0.14, 0.01), 0x26282b, [0, 0.51, 0.03])],
  banc: () => [part(b3(1.6, 0.06, 0.42, 0.015), 0x9a6b42, [0, 0.45, 0.03]), part(b3(1.6, 0.3, 0.05, 0.015), 0x9a6b42, [0, 0.65, -0.21]), part(b3(0.07, 0.45, 0.42, 0.01), 0x3a3f45, [-0.66, 0.22, 0.02]), part(b3(0.07, 0.45, 0.42, 0.01), 0x3a3f45, [0.66, 0.22, 0.02])],
  chevalet: () => [part(b3(0.58, 0.98, 0.04, 0.01), 0x8a5f3c, [0, 0.49, 0.12]), part(b3(0.48, 0.78, 0.02, 0.005), 0x2c3136, [0, 0.52, 0.145]), part(b3(0.58, 0.98, 0.04, 0.01), 0x8a5f3c, [0, 0.49, -0.12])],
  scooter: () => [part(b3(1.1, 0.28, 0.34, 0.08), 0xd9d2c0, [-0.05, 0.52, 0]), part(b3(0.6, 0.12, 0.3, 0.05), 0x4a2f27, [-0.25, 0.74, 0]), part(b3(0.12, 0.7, 0.4, 0.05), 0xd9d2c0, [0.52, 0.62, 0]), part(b3(0.06, 0.08, 0.6, 0.02), 0x2b2e32, [0.5, 1.04, 0]), part(paintable(rod(0.24, 0.12, 18)), 0x26282b, [-0.58, 0.24, 0]), part(paintable(rod(0.24, 0.12, 18)), 0x26282b, [0.58, 0.24, 0]), part(ball(0.08, 10), 0xfff0cc, [0.6, 0.88, 0], 0.8)],
  borne: () => [part(rod(0.15, 0.66, 14), 0xc0392b, [0, 0.33, 0]), part(ball(0.15, 12), 0xc0392b, [0, 0.66, 0]), part(rod(0.19, 0.06, 14), 0x9c2e23, [0, 0.03, 0]), part(b3(0.38, 0.12, 0.12, 0.03), 0xd9c7a0, [0, 0.45, 0])],
  enceinte: () => [part(b3(0.5, 1, 0.43, 0.02), 0x2a2c30, [0, 0.5, -0.01]), part(paintable(rod(0.17, 0.03, 20), "z"), 0x55595f, [0, 0.34, 0.205]), part(paintable(rod(0.09, 0.03, 16), "z"), 0x55595f, [0, 0.74, 0.205])],
  frigo: () => [part(b3(0.7, 1.8, 0.66, 0.05), 0xdfe3e2, [0, 0.9, -0.02]), part(b3(0.68, 0.015, 0.02, 0.004), 0x6f7479, [0, 1.2, 0.315]), part(b3(0.03, 0.4, 0.04, 0.01), 0x8b9196, [-0.26, 1.45, 0.33]), part(b3(0.03, 0.6, 0.04, 0.01), 0x8b9196, [-0.26, 0.8, 0.33])],
  machine: () => [part(b3(0.7, 1.1, 0.68, 0.03), 0x2a4d3e, [0, 0.55, -0.01]), part(b3(0.7, 0.6, 0.5, 0.05), 0xc89b3c, [0, 1.4, -0.1]), part(b3(0.54, 0.34, 0.04, 0.01), 0xfff3c8, [0, 1.36, 0.16], 0.9), part(b3(0.6, 0.06, 0.2, 0.02), 0x3a3d42, [0, 1.05, 0.24])],
  chaise: () => [part(b3(0.46, 0.09, 0.46, 0.03), 0x8c232a, [0, 0.47, 0.01]), part(b3(0.46, 0.46, 0.07, 0.03), 0x8c232a, [0, 0.72, -0.21]), ...([[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]] as const).map(([x, z]) => part(b3(0.045, 0.44, 0.045, 0.008), 0x3d261c, [x, 0.22, z]))],
  poteau: () => [part(rod(0.165, 0.035, 20), 0xc89b3c, [0, 0.018, 0]), part(rod(0.028, 0.92, 10), 0xc89b3c, [0, 0.48, 0]), part(ball(0.05, 12), 0xd9b15a, [0, 0.95, 0]), part(rod(0.045, 0.06, 12), 0x8c232a, [0, 0.8, 0])],
  vase: () => [part(rod(0.13, 0.1, 18, 0.2), 0xe9e1cf, [0, 0.05, 0]), part(ball(0.27, 18), 0xe9e1cf, [0, 0.36, 0]), part(rod(0.12, 0.3, 16, 0.17), 0xe9e1cf, [0, 0.74, 0]), part(rod(0.278, 0.05, 24), 0x2b3f66, [0, 0.36, 0])],
  statue: () => [part(b3(0.6, 0.34, 0.6, 0.02), 0xb9ab92, [0, 0.17, 0]), part(rod(0.2, 0.8, 14, 0.14), 0xdfd8ca, [0, 0.74, 0]), part(ball(0.21, 14), 0xdfd8ca, [0, 1.24, 0]), part(ball(0.13, 14), 0xdfd8ca, [0, 1.68, 0]), part(rod(0.05, 0.14, 10), 0xdfd8ca, [0, 1.5, 0])],
  chariot: () => [part(b3(0.88, 0.04, 0.48, 0.01), 0xc89b3c, [0, 0.8, 0]), part(b3(0.88, 0.04, 0.48, 0.01), 0xc89b3c, [0, 0.28, 0]), ...([[-0.4, -0.2], [0.4, -0.2], [-0.4, 0.2], [0.4, 0.2]] as const).map(([x, z]) => part(b3(0.03, 0.88, 0.03, 0.006), 0xc89b3c, [x, 0.49, z])), part(rod(0.1, 0.2, 14), 0xe8ecee, [0.2, 0.92, 0]), part(b3(0.3, 0.05, 0.24, 0.02), 0xefe6d5, [-0.18, 0.845, 0])],
  coffre: () => [part(b3(0.8, 1, 0.66, 0.03), 0x3a3d42, [0, 0.5, -0.02]), part(b3(0.62, 0.8, 0.04, 0.02), 0x4b4f55, [0, 0.5, 0.32]), part(paintable(rod(0.1, 0.05, 18), "z"), 0xb5bdc2, [0.06, 0.55, 0.335])],
  valise: () => [part(b3(0.5, 0.56, 0.26, 0.05), 0x324a6d, [0, 0.34, 0]), part(b3(0.03, 0.12, 0.02, 0.005), 0xb5bdc2, [-0.1, 0.64, 0]), part(b3(0.03, 0.12, 0.02, 0.005), 0xb5bdc2, [0.1, 0.64, 0]), part(b3(0.24, 0.025, 0.03, 0.008), 0x26282b, [0, 0.69, 0])],
  billets: () => [part(b3(0.8, 1.9, 0.56, 0.03), 0x2563a8, [0, 0.95, -0.02]), part(b3(0.5, 0.36, 0.03, 0.01), 0xeaf6ff, [0, 1.35, 0.265], 0.8), part(b3(0.5, 0.05, 0.12, 0.01), 0x9aa3aa, [0, 1.08, 0.24]), part(b3(0.4, 0.14, 0.03, 0.01), 0x1c2a3a, [0, 0.72, 0.265])],
  plan: () => [part(b3(1.1, 1.5, 0.12, 0.02), 0x4a5662, [0, 1.15, 0]), part(b3(0.98, 1.36, 0.02, 0.005), 0xf2f8fc, [0, 1.15, 0.065], 0.55), part(b3(0.8, 0.02, 0.022, 0.004), 0x2563a8, [0, 1.3, 0.07], 0.4), part(b3(0.02, 0.9, 0.022, 0.004), 0xd4622a, [0.1, 1.15, 0.07], 0.4), part(b3(0.08, 0.42, 0.08, 0.01), 0x4a5662, [-0.42, 0.2, 0]), part(b3(0.08, 0.42, 0.08, 0.01), 0x4a5662, [0.42, 0.2, 0])],
  menage: () => [part(b3(0.88, 0.1, 0.48, 0.02), 0x6c7378, [0, 0.2, 0]), part(b3(0.36, 0.6, 0.42, 0.04), 0xe0b432, [0.24, 0.56, 0]), part(b3(0.34, 0.3, 0.4, 0.03), 0x4a5662, [-0.24, 0.42, 0]), part(rod(0.02, 0.74, 8), 0xb08a5a, [-0.32, 0.62, 0.1]), part(b3(0.04, 0.12, 0.46, 0.01), 0x9aa3aa, [0.42, 0.93, 0])],
  armoire: () => [part(b3(1, 1.2, 0.57, 0.02), 0x5f706a, [0, 0.6, -0.01]), part(b3(0.015, 1.05, 0.02, 0.004), 0x46544f, [0, 0.6, 0.285]), part(b3(0.18, 0.12, 0.02, 0.005), 0xe0b432, [-0.26, 0.9, 0.285]), part(b3(0.03, 0.14, 0.03, 0.006), 0xb5bdc2, [0.08, 0.6, 0.295])],
  poubelle: () => [part(rod(0.27, 0.8, 18, 0.29), 0x4a5058, [0, 0.4, 0]), part(rod(0.3, 0.1, 18), 0x363a40, [0, 0.86, 0])],
  caisse: () => [part(b3(0.8, 0.7, 0.8, 0.02), 0xa67c4d, [0, 0.35, 0])],
  cone: () => [part(rod(0.16, 0.66, 14, 0.03), 0xe0702a, [0, 0.36, 0]), part(b3(0.42, 0.04, 0.42, 0.01), 0x2a2c30, [0, 0.02, 0])],
};
/** Cylindre couché : roue (axe z) ou membrane (axe z aussi, tournée vers l'avant). */
function paintable(g: G, _axis: "z" = "z"): G {
  return g.rotateX(Math.PI / 2);
}

/** Un modèle répété : remis à zéro à chaque image, puis rempli. Un seul appel de dessin pour tous. */
export class Batch {
  readonly mesh: THREE.InstancedMesh;
  n = 0;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, private readonly max: number, shadow = true) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = this.mesh.receiveShadow = shadow;
    // Les bornes ne suivent pas les instances : le tri par le champ de vision se fait en amont.
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }
  add(m: THREE.Matrix4): void {
    if (this.n < this.max) this.mesh.setMatrixAt(this.n++, m);
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const at = new THREE.Vector3();
const size = new THREE.Vector3();
/** Pose d'un objet : sa largeur en travers de `dir`, son avant vers `dir`. */
export function pose(out: THREE.Matrix4, x: number, y: number, z: number, dir: number, sx = 1, sy = 1): THREE.Matrix4 {
  return out.compose(at.set(x, z, -y), q.setFromAxisAngle(UP, dir + Math.PI / 2), size.set(sx, sy, sx));
}

export class Objects {
  readonly group = new THREE.Group();
  readonly batches: Batch[];
  readonly material: THREE.Material;

  constructor(light: Light) {
    this.material = dressMaterial(placeMaterial(light, { bulbs: true }));
    this.batches = PROPS.map((p) => {
      const b = new Batch(assemble(SHAPES[p.id]!().map((g) => g)), this.material, 40);
      this.group.add(b.mesh);
      return b;
    });
    light.maps.props(this.batches);
  }

  /** Remplace les formes simples par les modèles livrés. */
  async load(): Promise<void> {
    await Promise.all(PROPS.map(async (p, k) => {
      const parts = await model(p.id);
      const geo = parts?.get(p.id) ?? parts?.values().next().value;
      if (!geo) return;
      const mesh = this.batches[k]!.mesh;
      mesh.geometry.dispose();
      mesh.geometry = geo;
    }));
  }

  begin(): void {
    for (const b of this.batches) b.n = 0;
  }
  add(k: number, m: THREE.Matrix4): void {
    this.batches[k]?.add(m);
  }
  end(): void {
    for (const b of this.batches) b.end();
  }
  dispose(): void {
    for (const b of this.batches) b.mesh.geometry.dispose(), b.mesh.dispose();
    this.material.dispose();
  }
}
