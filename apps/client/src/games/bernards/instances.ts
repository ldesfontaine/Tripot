import * as THREE from "three";

/** Un modèle répété : remis à zéro à chaque image, puis rempli. Un seul appel de dessin pour tous. */
export class Batch {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private static readonly white = new THREE.Color(1, 1, 1);

  constructor(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    private readonly max: number,
    shadow = true,
  ) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, Batch.white);
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = shadow;
    // Les bornes ne suivent pas les instances : le tri par le champ de vision se fait en amont.
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  begin(): void {
    this.n = 0;
  }

  add(m: THREE.Matrix4, color?: THREE.Color): void {
    if (this.n >= this.max) return;
    this.mesh.setMatrixAt(this.n, m);
    this.mesh.setColorAt(this.n, color ?? Batch.white);
    this.n++;
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

const e = new THREE.Euler();
const q = new THREE.Quaternion();
const p = new THREE.Vector3();
const s = new THREE.Vector3();

/** Matrice à partir d'une position, de rotations (lacet, puis tangage, puis roulis) et d'une échelle. */
export function pose(out: THREE.Matrix4, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0, sx = 1, sy = sx, sz = sx): THREE.Matrix4 {
  // Avant = +X : pencher en avant tourne autour de Z (négatif), pencher de côté autour de X.
  e.set(roll, yaw, -pitch, "YZX");
  return out.compose(p.set(x, y, z), q.setFromEuler(e), s.set(sx, sy, sz));
}
