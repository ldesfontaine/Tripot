import * as THREE from "three";

/*
 * Ombres en deux temps. Le décor porte des ombres qui ne changent presque jamais : elles sont calculées
 * une fois et gardées. Quand un pion bouge, on repart de cette copie et on n'y ajoute que ce qui bouge.
 * Rien ne bouge : rien n'est recalculé.
 */

/** Couches lues par la caméra d'ombre : décor posé, pièces mobiles. La couche 0 reste celle de l'image. */
const STILL = 1;
const MOVER = 2;
/** Couche des seules lampes : une passe qui ne dessine aucun objet, juste les ombres. */
const LAMPS = 5;

export class ShadowCache {
  private readonly shadow: THREE.DirectionalLightShadow;
  private cache: THREE.WebGLRenderTarget | null = null;
  private readonly void = new THREE.WebGLRenderTarget(1, 1);
  private readonly probe = new THREE.PerspectiveCamera();
  private readonly gl: WebGL2RenderingContext;
  private readonly depths = new Map<string, THREE.Material>();
  private stale = true;
  private stirred = true;
  /** Vrai entre la préparation et la passe d'ombre de l'image : son effacement devient une recopie. */
  private armed = false;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, key: THREE.DirectionalLight) {
    this.shadow = key.shadow;
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.probe.layers.set(LAMPS);
    const clear = renderer.clear.bind(renderer);
    renderer.clear = (color, depth, stencil) => {
      if (this.armed && this.shadow.map && renderer.getRenderTarget() === this.shadow.map) {
        this.armed = false;
        this.copy(this.cache!, this.shadow.map);
      } else clear(color, depth, stencil);
    };
  }

  /** Range les objets qui portent ombre ; à refaire si `castShadow` change. */
  sort(movers: readonly THREE.Object3D[]): void {
    this.scene.traverse((o) => {
      if ((o as THREE.Light).isLight) o.layers.enable(LAMPS);
      if (o.castShadow && o instanceof THREE.Mesh) o.customDepthMaterial = this.depthFor(o);
      o.layers.disable(MOVER);
      o.layers.enable(STILL);
    });
    for (const m of movers) this.mover(m, true);
    this.stale = true;
  }

  /**
   * Une matière d'ombre par sorte d'objet : avec une seule pour tous, le moteur recalcule son programme à
   * chaque changement de sorte, à chaque image.
   */
  private depthFor(o: THREE.Mesh): THREE.Material {
    const kind = o instanceof THREE.BatchedMesh ? "lot" : o instanceof THREE.InstancedMesh ? (o.instanceColor ? "teint" : "série") : "seul";
    let m = this.depths.get(kind);
    if (!m) this.depths.set(kind, (m = new THREE.MeshDepthMaterial()));
    return m;
  }

  /** Fait passer un objet du décor aux pièces mobiles, ou l'inverse. */
  mover(root: THREE.Object3D, on: boolean): void {
    root.traverse((o) => {
      o.layers[on ? "enable" : "disable"](MOVER);
      o.layers[on ? "disable" : "enable"](STILL);
    });
    this.stale = true;
  }

  /** Une pièce mobile a bougé. */
  stir(): void {
    this.stirred = true;
  }

  /** Le décor a changé (gage, éclaircie, taille de la carte d'ombre). */
  redo(): void {
    this.stale = true;
  }

  /** Juste avant de dessiner l'image : prépare ce qui doit l'être, et rien de plus. */
  prepare(): void {
    if (!this.renderer.shadowMap.enabled || !(this.stale || this.stirred)) return;
    const { shadow, renderer } = this;
    if (this.stale) {
      shadow.camera.layers.set(STILL);
      renderer.shadowMap.needsUpdate = true;
      renderer.setRenderTarget(this.void);
      renderer.render(this.scene, this.probe);
      renderer.setRenderTarget(null);
      if (!shadow.map) return;
      this.keep(shadow.map);
    }
    this.stale = this.stirred = false;
    shadow.camera.layers.set(MOVER);
    renderer.shadowMap.needsUpdate = true;
    this.armed = true;
  }

  private keep(map: THREE.RenderTarget): void {
    if (this.cache?.width !== map.width) {
      this.drop();
      const { width, height } = map;
      this.cache = new THREE.WebGLRenderTarget(width, height, { depthTexture: new THREE.DepthTexture(width, height, THREE.UnsignedIntType) });
      this.renderer.initRenderTarget(this.cache);
    }
    this.copy(map, this.cache!);
  }

  private copy(from: THREE.RenderTarget, to: THREE.RenderTarget): void {
    const { gl, renderer } = this;
    const buffer = (t: THREE.RenderTarget) => (renderer.properties.get(t) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer;
    const back = renderer.getRenderTarget();
    renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, buffer(from));
    renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, buffer(to));
    gl.blitFramebuffer(0, 0, from.width, from.height, 0, 0, to.width, to.height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, null);
    renderer.setRenderTarget(back);
  }

  private drop(): void {
    this.cache?.depthTexture?.dispose();
    this.cache?.dispose();
    this.cache = null;
  }

  dispose(): void {
    this.drop();
    this.void.dispose();
    for (const m of this.depths.values()) m.dispose();
  }
}
