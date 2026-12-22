import * as THREE from "three";
import type { SkinSource } from "../../common/models/material.js";
import { dressMaterial } from "../../common/models/material.js";
import { TORCHES } from "./shader.js";

/*
 * Les ombres des torches. Une seule carte de profondeur, un carré par torche, refaite à chaque image : la main bouge
 * toujours. On y dessine les volumes visibles du lieu, les objets et les personnages qui passent dans le cône.
 */

/** Couches de Three.js : ce qui arrête une torche, et, à part, ce qui a un squelette. */
const SOLID = 1;
const BODY = 2;
/** Premier mur qui compte, et premier corps : la lampe part des yeux du porteur, il ne se fait pas d'ombre à lui-même. */
const NEAR = 0.28;
const BODY_NEAR = 0.95;

export class TorchMaps {
  readonly map: THREE.WebGLRenderTarget;
  readonly mats = Array.from({ length: TORCHES }, () => new THREE.Matrix4());
  private readonly eyes = Array.from({ length: TORCHES }, () => new THREE.PerspectiveCamera(30, 1, NEAR, 20));
  private readonly plain = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4 });
  private skin: THREE.Material | null = null;
  private side = 512;
  private readonly to = new THREE.Vector3();

  constructor() {
    const depth = new THREE.DepthTexture(this.side * TORCHES, this.side, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.magFilter = depth.minFilter = THREE.LinearFilter;
    this.map = new THREE.WebGLRenderTarget(this.side * TORCHES, this.side, { depthTexture: depth, format: THREE.RedFormat, generateMipmaps: false });
    this.map.scissorTest = true;
  }

  get texture(): THREE.DepthTexture {
    return this.map.depthTexture!;
  }
  /** Côté d'une carte, selon le cran. */
  size(side: number): void {
    if (side === this.side) return;
    this.side = side;
    this.map.setSize(side * TORCHES, side);
  }

  /** Cet objet, et ce qu'il contient, arrête la lumière d'une torche. */
  static solid(o: THREE.Object3D): void {
    o.traverse((c) => c.layers.enable(SOLID));
  }
  bodies(figures: SkinSource & { group: THREE.Group }): void {
    figures.group.traverse((c) => c.layers.enable(BODY));
    this.skin?.dispose();
    const mat = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4 });
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vAway;").replace("#include <project_vertex>", "#include <project_vertex>\nvAway = length(mvPosition.xyz);");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vAway;").replace("#include <clipping_planes_fragment>", `if (vAway < ${BODY_NEAR}) discard;`);
    };
    mat.customProgramCacheKey = () => "torche";
    this.skin = dressMaterial(mat, { skin: figures, paint: false });
  }

  /** Pointe la carte d'une torche. Place et direction dans le repère de l'image. */
  aim(i: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, cos: number, range: number): void {
    const c = this.eyes[i]!;
    c.position.set(x, y, z);
    c.up.set(0, Math.abs(dy) > 0.95 ? 0 : 1, Math.abs(dy) > 0.95 ? 1 : 0);
    c.lookAt(this.to.set(x + dx, y + dy, z + dz));
    // Un rien plus large que le cône : le bord doux ne touche jamais le bord de la carte.
    c.fov = Math.min(150, ((2 * Math.acos(cos) * 180) / Math.PI) * 1.06 + 1);
    c.far = range;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    const m = this.mats[i]!.set(0.5 / TORCHES, 0, 0, (i + 0.5) / TORCHES, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    m.multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
  }

  /** Dessine la carte d'une torche déjà pointée. */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, i: number): void {
    const { side, map } = this;
    const eye = this.eyes[i]!;
    const back = scene.background;
    const auto = scene.matrixWorldAutoUpdate;
    const was = renderer.getRenderTarget();
    scene.background = null;
    scene.matrixWorldAutoUpdate = false;
    map.viewport.set(i * side, 0, side, side);
    map.scissor.set(i * side, 0, side, side);
    renderer.setRenderTarget(map);
    renderer.clear();
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    eye.layers.set(SOLID);
    scene.overrideMaterial = this.plain;
    renderer.render(scene, eye);
    if (this.skin) {
      eye.layers.set(BODY);
      scene.overrideMaterial = this.skin;
      renderer.render(scene, eye);
    }
    scene.overrideMaterial = null;
    scene.background = back;
    scene.matrixWorldAutoUpdate = auto;
    renderer.autoClear = clear;
    renderer.setRenderTarget(was);
  }

  dispose(): void {
    this.map.dispose();
    this.texture.dispose();
    this.plain.dispose();
    this.skin?.dispose();
  }
}
