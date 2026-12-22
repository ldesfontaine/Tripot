import * as THREE from "three";
import type { GlowPose } from "@tripot/shared/theheist";
import { gentle } from "../common/prefs.js";

/*
 * Effets : particules, tirs, fusées, anneaux. Des panneaux face caméra dans un seul appel de dessin, tirés
 * d'une réserve fixe : rien ne se crée en jeu.
 */

const MAX = 360;
interface Bit {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  life: number; max: number; size: number; grow: number; r: number; g: number; b: number; a: number; fall: number; soft: number;
}
const c = new THREE.Color();

const flat = new THREE.Matrix4();
/** Ombres peintes au sol, pour le cran bas : un appel de dessin au lieu d'une seconde scène vue du soleil. */
export class Spots {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  constructor(private readonly max = 110) {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: "varying vec2 vP; void main() { vP = position.xz * 2.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec2 vP; void main() { float a = 1.0 - smoothstep(0.25, 1.0, length(vP)); gl_FragColor = vec4(0.03, 0.02, 0.03, a * 0.5); }",
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
  }
  begin(): void {
    this.n = 0;
  }
  /** Repère de l'image : y vers le haut. */
  add(x: number, y: number, z: number, width: number, depth: number, turn: number): void {
    if (this.n >= this.max) return;
    const c0 = Math.cos(turn);
    const s0 = Math.sin(turn);
    this.mesh.setMatrixAt(this.n++, flat.set(c0 * width, 0, s0 * depth, x, 0, 1, 0, y + 0.015, -s0 * width, 0, c0 * depth, z, 0, 0, 0, 1));
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

export class Effects {
  readonly group = new THREE.Group();
  private readonly bits: Bit[] = Array.from({ length: MAX }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0, grow: 0, r: 0, g: 0, b: 0, a: 0, fall: 0, soft: 0 }));
  private next = 0;
  /** Temps depuis la dernière bouffée de fumée. */
  private puff = 0;
  private readonly mesh: THREE.InstancedMesh;
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly look: THREE.InstancedBufferAttribute;
  private readonly soft: THREE.InstancedBufferAttribute;
  private readonly beams: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; t: number }[] = [];
  private readonly rings: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; t: number; max: number; r: number }[] = [];
  /** Cran bas : moitié moins de particules. */
  sparse = false;

  constructor() {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.soft = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    for (const a of [this.at, this.look, this.soft]) a.setUsage(THREE.DynamicDrawUsage);
    quad.setAttribute("at", this.at);
    quad.setAttribute("look", this.look);
    quad.setAttribute("soft", this.soft);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: "attribute vec4 at; attribute vec4 look; attribute float soft; varying vec4 vLook; varying vec2 vP; varying float vSoft; void main() { vLook = look; vP = position.xy * 2.0; vSoft = soft; vec4 p = modelViewMatrix * vec4(at.xyz, 1.0); p.xy += position.xy * at.w; gl_Position = projectionMatrix * p; }",
      fragmentShader: "varying vec4 vLook; varying vec2 vP; varying float vSoft; void main() { float d = length(vP); float a = vSoft > 0.5 ? 1.0 - smoothstep(0.1, 1.0, d) : 1.0 - smoothstep(0.7, 0.9, d); if (a < 0.01) discard; gl_FragColor = vec4(vLook.rgb, vLook.a * a); }",
    });
    this.mesh = new THREE.InstancedMesh(quad, mat, MAX);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.group.add(this.mesh);
    const tube = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
      m.visible = false;
      m.renderOrder = 9;
      this.beams.push({ mesh: m, t: 0 });
      this.group.add(m);
    }
    const ring = new THREE.RingGeometry(0.93, 1, 56).rotateX(-Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false;
      m.renderOrder = 7;
      this.rings.push({ mesh: m, t: 0, max: 1, r: 1 });
      this.group.add(m);
    }
  }

  /** Positions dans le repère de l'image (y vers le haut). */
  emit(o: { x: number; y: number; z: number; vx?: number; vy?: number; vz?: number; life: number; size: number; grow?: number; color: number; a?: number; fall?: number; soft?: boolean }): void {
    if (this.sparse && this.next % 2) this.next++;
    const b = this.bits[this.next++ % MAX]!;
    c.setHex(o.color);
    b.x = o.x; b.y = o.y; b.z = o.z; b.vx = o.vx ?? 0; b.vy = o.vy ?? 0; b.vz = o.vz ?? 0;
    b.life = b.max = o.life; b.size = o.size; b.grow = o.grow ?? 0; b.r = c.r; b.g = c.g; b.b = c.b; b.a = o.a ?? 1; b.fall = o.fall ?? 0; b.soft = o.soft ? 1 : 0;
  }
  burst(x: number, y: number, z: number, n: number, o: { speed: number; up?: number; life: number; size: number; colors: readonly number[]; fall?: number; grow?: number; a?: number; soft?: boolean }): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = o.speed * (0.4 + Math.random() * 0.6);
      this.emit({ ...o, x, y, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: (o.up ?? 1.5) * (0.5 + Math.random() * 0.7), life: o.life * (0.6 + Math.random() * 0.4), size: o.size * (0.6 + Math.random() * 0.6), color: o.colors[i % o.colors.length]! });
    }
  }
  beam(from: THREE.Vector3, to: THREE.Vector3, color: number): void {
    const b = this.beams.reduce((p, q) => (q.t < p.t ? q : p));
    b.t = 0.16;
    b.mesh.position.copy(from);
    b.mesh.lookAt(to);
    b.mesh.scale.set(0.018, 0.018, from.distanceTo(to));
    b.mesh.material.color.setHex(color);
    b.mesh.visible = true;
  }
  ring(x: number, y: number, z: number, r: number, color: number, life = 0.7): void {
    const g = this.rings.reduce((p, q) => (q.t < p.t ? q : p));
    g.t = g.max = life;
    g.r = r;
    g.mesh.position.set(x, y, z);
    g.mesh.material.color.setHex(color);
    g.mesh.visible = true;
  }

  /** Fusées éclairantes au sol, éclairs de tir : un cœur vif et un halo. */
  private shine(glows: readonly GlowPose[], time: number, dt: number): number {
    let n = 0;
    this.puff += dt;
    const smoke = this.puff > 0.13;
    if (smoke) this.puff = 0;
    for (const k of glows) {
      const flare = k.kind === 1;
      const a = Math.min(1, k.left / 6) * (flare && !gentle() ? 0.88 + 0.12 * Math.sin(time * 31 + k.x) * Math.sin(time * 19) : 1);
      if (flare && smoke) {
        this.emit({ x: k.x, y: k.z - 0.4, z: -k.y, vx: 0.16 * Math.sin(time * 3), vy: 0.62, vz: 0.16 * Math.cos(time * 2.3), life: 2.4, size: 0.3, grow: 0.55, color: 0xc98a78, a: 0.17, soft: true });
        if (!gentle()) this.emit({ x: k.x, y: k.z - 0.5, z: -k.y, vx: 1.6 * Math.sin(time * 97), vy: 1.5 + 0.8 * Math.sin(time * 53), vz: 1.6 * Math.cos(time * 71), life: 0.45, size: 0.05, color: 0xffc890, fall: 6 });
      }
      for (const [size, alpha, soft] of flare ? ([[0.2, 1, 0], [0.7, 0.9, 1], [1.8, 0.5, 1], [5.5, 0.2, 1]] as const) : ([[0.5, 0.8, 1], [1.6, 0.22, 1]] as const)) {
        this.at.setXYZW(n, k.x, k.z - (flare ? 0.55 : 0), -k.y, size);
        this.look.setXYZW(n, 1, flare ? (size < 0.5 ? 0.86 : 0.42) : 0.86, flare ? (size < 0.5 ? 0.7 : 0.2) : 0.6, alpha * a);
        this.soft.setX(n++, soft);
      }
    }
    return n;
  }

  frame(dt: number, glows: readonly GlowPose[], time: number): void {
    let n = this.shine(glows, time, dt);
    for (const b of this.bits) {
      if (b.life <= 0) continue;
      b.life -= dt;
      if (b.life <= 0 || n >= MAX) continue;
      b.vy -= b.fall * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      b.size += b.grow * dt;
      const k = b.life / b.max;
      this.at.setXYZW(n, b.x, b.y, b.z, b.size);
      this.look.setXYZW(n, b.r, b.g, b.b, b.a * Math.min(1, k * 2.2));
      this.soft.setX(n, b.soft);
      n++;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) this.at.needsUpdate = this.look.needsUpdate = this.soft.needsUpdate = true;
    for (const b of this.beams) {
      if (b.t <= 0) continue;
      b.t -= dt;
      b.mesh.material.opacity = Math.max(0, b.t / 0.16);
      b.mesh.visible = b.t > 0;
    }
    for (const g of this.rings) {
      if (g.t <= 0) continue;
      g.t -= dt;
      const k = 1 - Math.max(0, g.t / g.max);
      g.mesh.scale.setScalar(g.r * (1 - (1 - k) ** 3) + 0.05);
      g.mesh.material.opacity = (1 - k) * 0.75;
      g.mesh.visible = g.t > 0;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
    for (const x of [...this.beams, ...this.rings]) x.mesh.geometry.dispose(), x.mesh.material.dispose();
  }
}
