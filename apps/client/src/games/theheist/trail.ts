import * as THREE from "three";
import { loadMap, type ActorPose, type MapId, type Spot } from "@tripot/shared/theheist";

/*
 * Le chemin au sol, quand on porte du butin : des chevrons vers l'issue la plus proche à pied. Il suit les mêmes
 * passages que les robots, donc jamais un mur ni un rideau baissé.
 */
const MAX = 16;
const GAP = 0.95;
const FAR = 15;
const EVERY = 450;

export class Trail {
  readonly mesh: THREE.InstancedMesh;
  /** Points lissés : x, y, z à la suite, et la distance parcourue à chacun. */
  private readonly pts = new Float32Array(3 * 96);
  private readonly run = new Float32Array(96);
  private count = 0;
  private at = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly k = new THREE.Vector3();

  constructor() {
    const s = new THREE.Shape();
    s.moveTo(-0.24, -0.16).lineTo(0, 0.08).lineTo(0.24, -0.16).lineTo(0.24, 0.0).lineTo(0, 0.24).lineTo(-0.24, 0.0).closePath();
    const geo = new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffd071, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
  }

  /** `goals` : les issues possibles, ou null quand il n'y a rien à porter. */
  frame(map: MapId, me: ActorPose, goals: readonly Spot[] | null, now: number, time: number): void {
    if (!goals) return void ((this.mesh.visible = false), (this.at = 0));
    if (now > this.at) (this.at = now + EVERY), this.search(map, me, goals);
    let n = 0;
    const slide = (time * 1.1) % GAP;
    let i = 1;
    for (let d = 0.9 + slide; n < MAX && d < Math.min(FAR, this.run[this.count - 1] ?? 0); d += GAP) {
      while (i < this.count - 1 && this.run[i]! < d) i++;
      const [a, b] = [(i - 1) * 3, i * 3];
      const t = (d - this.run[i - 1]!) / Math.max(1e-4, this.run[i]! - this.run[i - 1]!);
      const [x0, y0, z0, x1, y1, z1] = [this.pts[a]!, this.pts[a + 1]!, this.pts[a + 2]!, this.pts[b]!, this.pts[b + 1]!, this.pts[b + 2]!];
      const size = Math.min(1, (d - 0.7) * 1.4) * Math.min(1, (FAR - d) / 3);
      this.p.set(x0 + (x1 - x0) * t, Math.max(z0, z1) + 0.03, -(y0 + (y1 - y0) * t));
      this.q.setFromAxisAngle(UP, Math.atan2(y1 - y0, x1 - x0) - Math.PI / 2);
      this.mesh.setMatrixAt(n++, this.m.compose(this.p, this.q, this.k.setScalar(Math.max(0.01, size))));
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) this.mesh.instanceMatrix.needsUpdate = true;
  }

  private search(map: MapId, me: ActorPose, goals: readonly Spot[]): void {
    const { nav } = loadMap(map);
    const from = nav.at(me.x, me.y, me.z);
    let best: number[] | null = null;
    for (const g of goals) {
      const path = nav.path(from, nav.at(g.x, g.y, g.z));
      if (path && (!best || path.length < best.length)) best = path;
    }
    this.count = 0;
    if (!best) return;
    // Moyenne glissante sur cinq nœuds : le chemin en escalier devient une courbe.
    const n = Math.min(95, best.length);
    this.pts.set([me.x, me.y, me.z], 0);
    this.run[0] = 0;
    for (let i = 0; i < n; i++) {
      let [x, y, w] = [0, 0, 0];
      const z = nav.nodes[best[i]!]!.z;
      for (let j = Math.max(0, i - 2); j <= Math.min(best.length - 1, i + 2); j++) {
        const o = nav.nodes[best[j]!]!;
        if (Math.abs(o.z - z) > 0.3) continue;
        (x += o.x), (y += o.y), w++;
      }
      const at = (i + 1) * 3;
      this.pts.set([x / w, y / w, z], at);
      this.run[i + 1] = this.run[i]! + Math.hypot(this.pts[at]! - this.pts[at - 3]!, this.pts[at + 1]! - this.pts[at - 2]!);
    }
    this.count = n + 1;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
const UP = new THREE.Vector3(0, 1, 0);

/** Les issues, posées au sol pour les voleurs : un disque et une lueur qui monte. Un seul maillage par issue. */
export class Doors {
  readonly group = new THREE.Group();
  private readonly mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { time: { value: 0 }, force: { value: 1 } },
    vertexShader: "attribute float up; varying float vUp; varying vec2 vP; void main() { vUp = up; vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform float time; uniform float force; varying float vUp; varying vec2 vP; void main() { float d = length(vP); float a = vUp < 0.0 ? smoothstep(0.55, 0.98, d) * 0.6 + 0.1 : (1.0 - vUp) * (1.0 - vUp) * (0.32 + 0.06 * sin(time * 2.4)); gl_FragColor = vec4(1.0, 0.82, 0.45, a * force); }",
  });
  private readonly geo: THREE.BufferGeometry;

  constructor() {
    // Disque unité (up = -1), puis un cylindre ouvert dont la lueur s'éteint vers le haut.
    const pos: number[] = [];
    const up: number[] = [];
    const N = 40;
    const at = (k: number): [number, number] => [Math.cos((k / N) * Math.PI * 2), Math.sin((k / N) * Math.PI * 2)];
    for (let k = 0; k < N; k++) {
      const [[x0, z0], [x1, z1]] = [at(k), at(k + 1)];
      pos.push(0, 0, 0, x1, 0, z1, x0, 0, z0);
      up.push(-1, -1, -1);
      for (const [x, y, z] of [[x0, 0, z0], [x1, 0, z1], [x1, 1, z1], [x0, 0, z0], [x1, 1, z1], [x0, 1, z0]] as const) pos.push(x, y, z), up.push(y);
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
    this.geo.setAttribute("up", new THREE.BufferAttribute(new Float32Array(up), 1));
  }
  open(exits: readonly (Spot & { r: number })[]): void {
    this.group.clear();
    for (const e of exits) {
      const m = new THREE.Mesh(this.geo, this.mat);
      m.position.set(e.x, e.z + 0.02, -e.y);
      m.scale.set(e.r, 1.5, e.r);
      m.renderOrder = 4;
      this.group.add(m);
    }
  }
  /** `carry` : on porte du butin, les issues s'allument. */
  frame(show: boolean, only: boolean, carry: boolean, time: number): void {
    this.group.visible = show;
    this.group.children.forEach((c, i) => (c.visible = !only || i === 0));
    this.mat.uniforms.time!.value = time;
    this.mat.uniforms.force!.value += ((carry ? 1.25 : 0.55) - (this.mat.uniforms.force!.value as number)) * 0.1;
  }
  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
