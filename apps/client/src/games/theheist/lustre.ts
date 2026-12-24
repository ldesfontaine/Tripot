import * as THREE from "three";
import { FALL, type Own } from "@tripot/shared/theheist";

/*
 * Le grand lustre du casino, qu'on lâche du balcon : la seule pièce du mobilier fixe qui bouge. Il est posé avec les autres (furnish.ts) ; on ne
 * fait que déplacer son exemplaire. Absent, parce que la salle est d'un seul tenant ou que le modèle n'est pas arrivé, rien ne bouge.
 */
const REST = 0.12;
const m = new THREE.Matrix4();
const p = new THREE.Vector3();
const k = new THREE.Vector3();
const q = new THREE.Quaternion();
const tilt = new THREE.Quaternion();
const AXIS = new THREE.Vector3(0.7, 0, 0.7);

export class Lustre {
  private mesh: THREE.InstancedMesh | null = null;
  private readonly from = new THREE.Matrix4();
  private at = -1;
  /** Temps de chute (s), -1 : accroché. */
  private t = -1;
  private shown = -2;

  constructor(
    private readonly own: Own,
    private readonly group: THREE.Group,
  ) {}

  drop(): void {
    if (this.t < 0) this.t = 0;
  }

  /** `down` : les règles le disent par terre. Une manche neuve le raccroche ; qui arrive en cours le trouve tombé. */
  frame(down: boolean, sec: number): void {
    if (!this.mesh && !this.find()) return;
    if (this.t >= 0 && !down && this.t > 1.2) this.t = -1;
    if (down && this.t < 0) this.t = 9;
    if (this.t >= 0) this.t += sec;
    this.from.decompose(p, q, k);
    // Il touche le sol au tick où les règles le brisent : ni le noir ni le fracas ne le devancent.
    const high = p.y - REST;
    const fall = this.t < 0 ? 0 : Math.min(high, high * ((this.t * 60) / FALL) ** 2);
    // Accroché ou par terre, il n'y a rien à refaire.
    if (fall === this.shown) return;
    this.shown = fall;
    p.y -= fall;
    if (fall === high) q.premultiply(tilt.setFromAxisAngle(AXIS.normalize(), 0.32));
    this.mesh!.setMatrixAt(this.at, m.compose(p, q, k));
    this.mesh!.instanceMatrix.needsUpdate = true;
  }

  private find(): boolean {
    const mesh = this.group.children.find((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh && o.name === "lustre");
    if (!mesh) return false;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      if (Math.hypot(m.elements[12]! - this.own.x, m.elements[14]! + this.own.y) < 0.6) (this.at = i), this.from.copy(m), (this.mesh = mesh);
    }
    return this.at >= 0;
  }
}
