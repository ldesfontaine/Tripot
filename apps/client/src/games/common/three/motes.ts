import * as THREE from "three";

/*
 * Petites choses qui volent : poussière d'une pièce posée, confettis. Un stock fixe, un seul appel de
 * dessin, rien d'alloué en jeu. Trajectoires calculées selon le temps écoulé.
 */

export interface MoteLook {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Chute (unités/s²) et freinage de l'air (par seconde). */
  gravity: number;
  drag: number;
  /** Grossit puis s'efface (poussière), ou garde sa taille jusqu'aux derniers instants. */
  puff: boolean;
}

/** Champs d'une particule : position, vitesse, rotation, vitesse de rotation, âge, vie, taille. */
const F = 11;

export class Motes {
  private readonly mesh: THREE.InstancedMesh;
  private readonly d: Float32Array;
  private readonly o = new THREE.Object3D();
  private next = 0;
  private alive = 0;

  constructor(parent: THREE.Object3D, private readonly look: MoteLook, private readonly capacity: number) {
    this.d = new Float32Array(capacity * F);
    this.mesh = new THREE.InstancedMesh(look.geometry, look.material, capacity);
    this.mesh.setColorAt(0, new THREE.Color(0xffffff));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /** Lance une particule ; le stock épuisé, la plus ancienne ressert. */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, color: THREE.Color): void {
    const k = this.next++ % this.capacity;
    const i = k * F;
    this.d.set([x, y, z, vx, vy, vz, Math.random() * 6, (Math.random() - 0.5) * 9, 0, life, size], i);
    this.mesh.setColorAt(k, color);
    this.mesh.instanceColor!.needsUpdate = true;
    this.mesh.visible = true;
    this.alive = 1;
  }

  /** Rend vrai tant qu'il reste quelque chose en l'air. */
  update(dt: number): boolean {
    if (!this.alive) return false;
    const { d, o } = this;
    const { gravity, drag, puff } = this.look;
    const slow = Math.exp(-drag * dt);
    this.alive = 0;
    for (let k = 0, i = 0; k < this.capacity; k++, i += F) {
      const life = d[i + 9]!;
      const age = (d[i + 8]! += dt);
      if (!life || age >= life) {
        o.scale.setScalar(0);
      } else {
        this.alive++;
        d[i + 4]! -= gravity * dt;
        for (let a = 0; a < 3; a++) {
          d[i + 3 + a]! *= slow;
          d[i + a]! += d[i + 3 + a]! * dt;
        }
        d[i + 6]! += d[i + 7]! * dt;
        const t = age / life;
        o.position.set(d[i]!, d[i + 1]!, d[i + 2]!);
        o.rotation.set(d[i + 6]!, d[i + 6]! * 0.7, d[i + 6]! * 0.4);
        o.scale.setScalar(d[i + 10]! * (puff ? (0.45 + 1.1 * Math.sqrt(t)) * (1 - t * t) : Math.min(1, (1 - t) * 6)));
      }
      o.updateMatrix();
      this.mesh.setMatrixAt(k, o.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = this.alive > 0;
    return this.alive > 0;
  }
}

/** Poussière claire, en petites boules mates. */
export class Dust {
  private readonly motes: Motes;
  private readonly tint = new THREE.Color();

  constructor(parent: THREE.Object3D) {
    this.motes = new Motes(parent, { geometry: new THREE.IcosahedronGeometry(0.5, 1), material: new THREE.MeshStandardMaterial({ roughness: 1, transparent: true, opacity: 0.55, depthWrite: false }), gravity: -0.25, drag: 5, puff: true }, 36);
  }

  /** Couronne de poussière au ras du sol. */
  puff(at: THREE.Vector3, n = 10, power = 1, color = 0xe9d5b0): void {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + Math.random() * 0.5;
      const v = power * (1.5 + Math.random());
      this.motes.emit(at.x + Math.cos(a) * 0.12, at.y + 0.03, at.z + Math.sin(a) * 0.12, Math.cos(a) * v, 0.35 * power, Math.sin(a) * v, 0.15 + Math.random() * 0.12, 0.55 + Math.random() * 0.3, this.tint.set(color));
    }
  }

  update(dt: number): boolean {
    return this.motes.update(dt);
  }
}

const PARTY = [0xd96542, 0xe8b04a, 0xe0607e, 0x8c9cff, 0xf6ead4, 0xb999c7];

/** Confettis de fin de partie : une gerbe, puis une chute lente. */
export class Confetti {
  private readonly motes: Motes;
  private readonly tint = new THREE.Color();

  constructor(parent: THREE.Object3D) {
    this.motes = new Motes(parent, { geometry: new THREE.PlaneGeometry(0.09, 0.055), material: new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide }), gravity: 3.4, drag: 1.5, puff: false }, 160);
  }

  burst(at: THREE.Vector3, n = 80): void {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const v = Math.random() * 2.6;
      this.motes.emit(at.x, at.y, at.z, Math.cos(a) * v, 4.5 + Math.random() * 3.4, Math.sin(a) * v, 0.8 + Math.random() * 0.7, 2.6 + Math.random() * 1.6, this.tint.set(PARTY[k % PARTY.length]!));
    }
  }

  update(dt: number): boolean {
    return this.motes.update(dt);
  }
}
