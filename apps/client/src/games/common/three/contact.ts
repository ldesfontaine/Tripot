import * as THREE from "three";
import { canvasTexture, makeCanvas } from "./textures.js";

/* Ombres de contact : une tache douce sous chaque pièce, peinte une fois. Un seul appel de dessin. */

/** Ombre seule, ou cernée d'ivoire : un pion se détache alors sur le sable comme sur une case sombre. */
function stain(ringed: boolean): HTMLCanvasElement {
  const S = 128;
  const h = S / 2;
  const [c, g] = makeCanvas(S, S);
  const spot = g.createRadialGradient(h, h, 0, h, h, h);
  const dark = (a: number) => `rgba(28, 12, 24, ${a})`;
  for (const [at, a] of ringed ? ([[0, 0.9], [0.68, 0.86], [0.8, 0.42], [1, 0]] as const) : ([[0, 0.62], [0.45, 0.5], [0.7, 0.22], [0.88, 0.05], [1, 0]] as const)) spot.addColorStop(at, dark(a));
  g.fillStyle = spot;
  g.fillRect(0, 0, S, S);
  if (ringed) {
    g.strokeStyle = "#fff3dc";
    g.lineWidth = S * 0.045;
    g.beginPath();
    g.arc(h, h, h * 0.62, 0, Math.PI * 2);
    g.stroke();
  }
  return c;
}

export class Contacts {
  private readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();

  constructor(parent: THREE.Object3D, count: number, ringed = false) {
    const geo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map: canvasTexture(stain(ringed)), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), count);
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
