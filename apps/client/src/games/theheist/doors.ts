import * as THREE from "three";
import type { Exit } from "@tripot/shared/theheist";
import { wordOf } from "./plan.js";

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
    fragmentShader: "uniform float time; varying float vUp; varying vec2 vP; void main() { float d = length(vP); float a = vUp < 0.0 ? smoothstep(0.55, 0.98, d) * 0.6 + 0.1 : (1.0 - vUp) * (1.0 - vUp) * (0.32 + 0.06 * sin(time * 2.4)); gl_FragColor = vec4(1.0, 0.86, 0.6, a); }",
  });
  private readonly geo: THREE.BufferGeometry;
  /** L'enseigne allumée au-dessus de la sortie ouverte. */
  private signs: THREE.SpriteMaterial[] = [];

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
  private plate(where: string): THREE.SpriteMaterial {
    const c = document.createElement("canvas");
    (c.width = 256), (c.height = 112);
    const g = c.getContext("2d")!;
    g.fillStyle = "#231814";
    g.fillRect(0, 0, 256, 112);
    g.strokeStyle = g.fillStyle = "#ffe2a8";
    g.lineWidth = 5;
    g.strokeRect(6, 6, 244, 100);
    g.font = "800 46px 'Bricolage Grotesque Variable'";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("SORTIE", 128, 40);
    // Le même mot que dans l'objectif.
    g.font = "700 30px 'Bricolage Grotesque Variable'";
    g.fillText(where, 128, 82, 232);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.SpriteMaterial({ map, fog: false });
  }
  open(exits: readonly Exit[]): void {
    this.group.clear();
    this.drop();
    this.signs = exits.map((e) => this.plate(wordOf(e)));
    for (const [i, e] of exits.entries()) {
      const m = new THREE.Mesh(this.geo, this.mat);
      m.position.set(e.x, e.z + 0.02, -e.y);
      m.scale.set(e.r, 2.8, e.r);
      m.renderOrder = 4;
      const sign = new THREE.Sprite(this.signs[i]);
      sign.scale.set(1.9, 0.83, 1);
      // Un peu en avant du seuil : un pilier ou un linteau ne la coupe pas.
      sign.position.set(e.x + Math.cos(e.dir) * 0.7, e.z + 2.45, -(e.y + Math.sin(e.dir) * 0.7));
      const both = new THREE.Group();
      both.add(m, sign);
      this.group.add(both);
    }
  }
  /** `exit` : celle qui est ouverte, -1 si aucune. De tout près, l'enseigne couvrirait l'écran : elle s'efface. */
  frame(exit: number, time: number, eye: THREE.Vector3): void {
    this.group.children.forEach((c, i) => {
      c.visible = i === exit;
      const sign = c.children[1]!;
      sign.visible = sign.position.distanceTo(eye) > 3.5;
    });
    this.mat.uniforms.time!.value = time;
  }
  private drop(): void {
    for (const s of this.signs) s.map?.dispose(), s.dispose();
  }
  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.drop();
  }
}
