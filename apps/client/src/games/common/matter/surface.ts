import * as THREE from "three";
import { tables, type Sheet } from "./kinds.js";
import { Sheets, type Side } from "./sheets.js";

/** Boîte d'un lieu et place de sa sonde, dans le repère de l'image. */
export interface Room {
  low: THREE.Vector3;
  high: THREE.Vector3;
  at: THREE.Vector3;
}

/**
 * Tout ce que matter.glsl.ts attend : feuilles, réglages des matières, sonde de reflets. Un seul exemplaire par écran de jeu. La sonde est un cube
 * pris une fois, lampes allumées ; sa force ne compte pas, chaque surface le rapporte à la lumière qu'elle reçoit.
 */
export class Surface {
  readonly sheets: Sheets;
  readonly uniforms: Record<string, { value: unknown }>;
  private readonly cube: THREE.WebGLCubeRenderTarget;
  private readonly k = new THREE.Vector2(0, 0);
  private readonly keep = new THREE.Vector2(1, 1);
  private taken = false;
  /** Part gardée : relief, sonde, nuances ; et ce qu'on a demandé. */
  private readonly part = [1, 1, 1];
  private cut = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, readonly names: readonly Sheet[], side = 128) {
    this.sheets = new Sheets(renderer, names);
    this.cube = new THREE.WebGLCubeRenderTarget(side, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.k.x = Math.log2(side);
    const t = tables(names);
    const u = <T>(value: T): { value: T } => ({ value });
    this.uniforms = {
      uRelief: this.sheets.relief, uGrain: this.sheets.grain, uKindA: u(t.a), uKindB: u(t.b), uKindLow: u(t.low), uKindHigh: u(t.high),
      uProbe: u(this.cube.texture), uProbeAt: u(new THREE.Vector3()), uProbeLow: u(new THREE.Vector3()), uProbeHigh: u(new THREE.Vector3(1, 1, 1)), uProbeK: u(this.k), uKeep: u(this.keep),
    };
  }

  load(side: Side): Promise<void> {
    return this.sheets.load(side);
  }

  /** Prend la sonde. Le cube ne peut pas se lire pendant qu'on l'écrit : une image vide tient sa place. */
  look(scene: THREE.Scene, room: Room, face?: (eye: THREE.Camera) => void): void {
    const { uProbe, uProbeAt, uProbeLow, uProbeHigh } = this.uniforms as Record<string, { value: any }>;
    uProbeAt!.value.copy(room.at);
    uProbeLow!.value.copy(room.low);
    uProbeHigh!.value.copy(room.high);
    this.k.y = 0;
    uProbe!.value = null;
    const eye = new THREE.CubeCamera(0.05, 60, this.cube);
    eye.position.copy(room.at);
    const auto = scene.matrixWorldAutoUpdate;
    const before = scene.onBeforeRender;
    if (face) scene.onBeforeRender = (_r, _s, cam) => face(cam);
    eye.update(this.renderer, scene);
    scene.onBeforeRender = before;
    scene.matrixWorldAutoUpdate = auto;
    uProbe!.value = this.cube.texture;
    this.taken = true;
    this.k.y = this.part[1]!;
  }

  /** Allège la matière : 1 sans relief, 2 sans reflet du lieu non plus, 3 sans nuances lentes. La teinte et le motif restent. */
  trim(steps: number): void {
    this.cut = steps;
  }
  /** Ce qui part ou revient le fait en un peu plus d'une seconde : l'œil n'y trouve pas de saut. */
  frame(sec: number): void {
    for (let i = 0; i < 3; i++) {
      const to = i < this.cut ? 0 : 1;
      const d = to - this.part[i]!;
      this.part[i] = Math.abs(d) < 0.004 ? to : this.part[i]! + Math.sign(d) * Math.min(Math.abs(d), sec / 1.3);
    }
    this.keep.set(this.part[0]!, this.part[2]!);
    if (this.taken) this.k.y = this.part[1]!;
  }

  dispose(): void {
    this.sheets.dispose();
    this.cube.dispose();
  }
}
