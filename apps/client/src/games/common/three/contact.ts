import * as THREE from "three";
import { canvasTexture, makeCanvas } from "./textures.js";

/* Ombres de contact : une tache douce sous chaque pièce, peinte une fois. Un seul appel de dessin. */

export class Contacts {
  private readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();

  constructor(parent: THREE.Object3D, count: number, opacity = 0.62) {
    const [c, g] = makeCanvas(64, 64);
    const spot = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    // Canal vert d'une carte d'opacité : plein sous la pièce, nul au bord.
    for (const [at, v] of [[0, 255], [0.45, 205], [0.7, 90], [0.88, 20], [1, 0]] as const) spot.addColorStop(at, `rgb(${v},${v},${v})`);
    g.fillStyle = spot;
    g.fillRect(0, 0, 64, 64);
    const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0x1c0c18, alphaMap: canvasTexture(c, false), transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), count);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    for (let k = 0; k < count; k++) this.hide(k);
    parent.add(this.mesh);
  }

  /** Tache n° k au sol, sous une pièce de rayon `r` levée de `lift` : plus haut, plus petite. */
  put(k: number, x: number, ground: number, z: number, r: number, lift = 0): void {
    const s = r / (1 + Math.max(0, lift) * 1.6);
    this.m.makeScale(s, 1, s).setPosition(x, ground + 0.006, z);
    this.mesh.setMatrixAt(k, this.m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  hide(k: number): void {
    this.mesh.setMatrixAt(k, this.m.makeScale(0, 0, 0));
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
