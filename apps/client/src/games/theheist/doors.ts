import * as THREE from "three";
import type { Exit } from "@tripot/shared/theheist";

/*
 * La sortie ouverte, dans le décor : un disque clair au sol et une lueur douce qui monte. Rien tant que la cible
 * n'est pas volée.
 */
export class Doors {
  readonly group = new THREE.Group();
  private readonly mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { time: { value: 0 } },
    vertexShader: "attribute float up; varying float vUp; varying vec2 vP; void main() { vUp = up; vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform float time; varying float vUp; varying vec2 vP; void main() { float d = length(vP); float a = vUp < 0.0 ? smoothstep(0.55, 0.98, d) * 0.6 + 0.1 : (1.0 - vUp) * (1.0 - vUp) * (0.32 + 0.06 * sin(time * 2.4)); gl_FragColor = vec4(0.62, 1.0, 0.72, a); }",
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
  open(exits: readonly Exit[]): void {
    this.group.clear();
    for (const e of exits) {
      const m = new THREE.Mesh(this.geo, this.mat);
      m.position.set(e.x, e.z + 0.02, -e.y);
      m.scale.set(e.r, 1.8, e.r);
      m.renderOrder = 4;
      this.group.add(m);
    }
  }
  /** `wide` : les deux sont ouvertes. */
  frame(exit: number, wide: boolean, time: number): void {
    this.group.children.forEach((c, i) => (c.visible = exit >= 0 && (wide || i === exit)));
    this.mat.uniforms.time!.value = time;
  }
  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
