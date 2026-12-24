import * as THREE from "three";

/*
 * Décor gardé en image. Quand plus rien ne se joue et que la caméra est posée, tout est immobile sauf quelques pièces : l'eau, les bateaux. On photographie
 * le reste une fois, couleur et profondeur, et chaque image suivante ne redessine que ce qui vit, par-dessus cette photo.
 *
 * La surface vivante (l'eau) est à part : elle touche tous les bords du décor. La photo est prise avec un trou à sa place, et retient, pixel par pixel, la
 * part que le décor occupe. L'eau se glisse dessous avec la part restante : le rivage garde exactement son lissage, sans liseré.
 *
 * Mémoire de la carte graphique : 12 octets par pixel avec post-traitement ; 40 sans, le lissage de la photo compris.
 */

/** Couche de ce qui vit. Le reste est sur la couche 0 ; la caméra ordinaire voit les deux. */
const LIVING = 6;

export interface Living {
  /** Grande surface plane et horizontale, opaque, sous le décor. */
  surface: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  /** Ce qui vit dessus : bateaux, animaux, lueur. */
  things: readonly THREE.Object3D[];
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** La photo, posée avant tout le reste. Là où l'eau se voit, même un peu, la profondeur est la sienne : elle passe, et ce qui flotte aussi. */
const FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec3 water;
void main() {
  gl_FragColor = texture2D(tColor, vUv);
  gl_FragDepth = gl_FragColor.a < 0.999 ? dot(water, vec3(vUv, 1.0)) : texture2D(tDepth, vUv).x;
}`;

/** Un rien plus loin que l'eau : à égalité, c'est elle qui gagne. */
const BEHIND = 5e-6;
/** Le lissage essaie l'eau jusqu'à trois huitièmes de pixel du centre ; la photo, elle, n'a qu'une profondeur par pixel. */
const REACH = 0.5;

/**
 * Profondeur d'un plan horizontal, telle que la carte graphique la range : affine à l'écran, trois nombres suffisent. Profondeur = u·x + v·y + z, avec
 * u et v de 0 à 1 depuis le coin bas gauche.
 */
export function planeDepth(camera: THREE.PerspectiveCamera, height: number, out = new THREE.Vector3()): THREE.Vector3 {
  const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert().transpose();
  const { x, y, z, w } = new THREE.Vector4(0, 1, 0, -height).applyMatrix4(m);
  return out.set(-x / z, -y / z, 0.5 - (w - x - y) / z / 2);
}

/**
 * La profondeur que la photo prend sous l'eau, pour une image de `w` sur `h` : juste derrière elle partout dans le pixel. Une marge fixe ne suffit pas : moins
 * l'image a de pixels, plus la profondeur change de l'un à l'autre, et une part de l'eau se perdrait.
 */
export function bedDepth(camera: THREE.PerspectiveCamera, height: number, w: number, h: number, out = new THREE.Vector3()): THREE.Vector3 {
  planeDepth(camera, height, out);
  out.z += BEHIND + (Math.abs(out.x) / w + Math.abs(out.y) / h) * REACH;
  return out;
}

/** Ce que l'eau touche autour d'elle : le creux d'une coque, son ombre de contact (part de l'écran). */
const MARGIN = 0.04;

export class Backdrop {
  /** Où l'eau se voit, dans l'image : x, y, largeur, hauteur, de 0 à 1 depuis le coin bas gauche. */
  readonly area = new THREE.Vector4(0, 0, 1, 1);
  /** Le décor sans ce qui vit : couleur, part du pixel qu'il occupe (alpha), profondeur. */
  private photo: THREE.WebGLRenderTarget | null = null;
  private readonly color: { value: THREE.Texture | null } = { value: null };
  private readonly depth: { value: THREE.Texture | null } = { value: null };
  private readonly sheet: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly hole = new THREE.ShaderMaterial({ vertexShader: "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "void main() { gl_FragColor = vec4(0.0); }", blending: THREE.NoBlending });
  private readonly under = { value: 0 };
  private readonly size = { value: new THREE.Vector2(1, 1) };

  constructor(
    scene: THREE.Scene,
    private readonly living: Living,
  ) {
    const tri = new THREE.BufferGeometry();
    tri.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.sheet = new THREE.Mesh(tri, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { tColor: this.color, tDepth: this.depth, water: { value: new THREE.Vector3() } }, depthFunc: THREE.AlwaysDepth, blending: THREE.NoBlending }));
    this.sheet.frustumCulled = false;
    this.sheet.renderOrder = -1e6;
    this.sheet.layers.set(LIVING);
    this.sheet.visible = false;
    scene.add(this.sheet);
    scene.traverse((o) => (o as THREE.Light).isLight && o.layers.enable(LIVING));
    living.surface.layers.enable(LIVING);
    for (const t of living.things) t.traverse((o) => (o.layers.disable(0), o.layers.enable(LIVING)));
    this.soak(living.surface.material);
  }

  /** L'eau apprend à se glisser sous la photo : sa part du pixel est ce que le décor laisse. */
  private soak(m: THREE.MeshStandardMaterial): void {
    const before = m.onBeforeCompile.bind(m);
    m.onBeforeCompile = (s, r) => {
      before(s, r);
      Object.assign(s.uniforms, { tPhoto: this.color, photoSize: this.size, underPhoto: this.under });
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform sampler2D tPhoto; uniform vec2 photoSize; uniform float underPhoto;")
        .replace("#include <dithering_fragment>", "#include <dithering_fragment>\nif (underPhoto > 0.5) gl_FragColor.a = 1.0 - texture2D(tPhoto, gl_FragCoord.xy / photoSize).a;");
    };
    m.needsUpdate = true;
  }

  /** À appeler une fois sur la caméra du plateau : elle voit le décor et ce qui vit. */
  static open(camera: THREE.Camera): void {
    camera.layers.enable(LIVING);
  }

  /** La pellicule, à la taille de l'image. `direct` : sans post-traitement, elle imite l'écran, tons et lissage compris ; la scène s'y dessine telle quelle. */
  private film(w: number, h: number, direct: boolean): THREE.WebGLRenderTarget {
    if (this.photo && direct !== this.photo.samples > 0) this.drop();
    if (!this.photo) {
      // Le format est dit en toutes lettres : sinon l'image et son lissage n'auraient pas le même, et la carte graphique refuserait la copie.
      const look = direct ? { type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace, internalFormat: "RGBA8" as const, samples: 4 } : { type: THREE.HalfFloatType };
      this.photo = new THREE.WebGLRenderTarget(w, h, { ...look, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      // Three.js ne traite comme l'écran que les cibles de la réalité virtuelle : même tons, mêmes couleurs.
      if (direct) (this.photo as THREE.WebGLRenderTarget & { isXRRenderTarget?: boolean }).isXRRenderTarget = true;
      this.color.value = this.photo.texture;
      this.depth.value = this.photo.depthTexture;
    }
    this.photo.setSize(w, h);
    this.size.value.set(w, h);
    return this.photo;
  }

  /** Photographie la scène sans ce qui vit. `shoot` la dessine et la range dans la pellicule qu'on lui donne. */
  capture(camera: THREE.PerspectiveCamera, w: number, h: number, direct: boolean, shoot: (film: THREE.WebGLRenderTarget) => void): void {
    const { surface } = this.living;
    const own = surface.material;
    const film = this.film(w, h, direct);
    camera.layers.disable(LIVING);
    (surface as THREE.Mesh).material = this.hole;
    shoot(film);
    surface.material = own;
    camera.layers.enable(LIVING);
    this.measure(camera);
    bedDepth(camera, surface.getWorldPosition(new THREE.Vector3()).y, w, h, this.sheet.material.uniforms.water!.value);
  }

  private measure(camera: THREE.PerspectiveCamera): void {
    const { surface } = this.living;
    surface.geometry.boundingBox ?? surface.geometry.computeBoundingBox();
    const { min, max } = surface.geometry.boundingBox!;
    const seen = new THREE.Box2();
    const p = new THREE.Vector3();
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      p.set(x, y, z).applyMatrix4(surface.matrixWorld).project(camera);
      seen.expandByPoint(new THREE.Vector2(p.x / 2 + 0.5, p.y / 2 + 0.5));
    }
    seen.expandByScalar(MARGIN);
    seen.min.clampScalar(0, 1);
    seen.max.clampScalar(0, 1);
    this.area.set(seen.min.x, seen.min.y, seen.max.x - seen.min.x, seen.max.y - seen.min.y);
  }

  /** Dessine la photo et ce qui vit, en un seul passage. `shoot` rend la scène avec cette caméra, dans la cible de son choix. */
  live(camera: THREE.PerspectiveCamera, shoot: () => void): void {
    const m = this.living.surface.material;
    const seen = camera.layers.mask;
    camera.layers.set(LIVING);
    this.sheet.visible = true;
    this.under.value = 1;
    // Ajoutée à la photo, déjà pesée par sa part.
    Object.assign(m, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor });
    shoot();
    m.blending = THREE.NormalBlending;
    this.under.value = 0;
    this.sheet.visible = false;
    camera.layers.mask = seen;
  }

  private drop(): void {
    this.photo?.depthTexture?.dispose();
    this.photo?.dispose();
    this.photo = null;
  }

  dispose(): void {
    this.drop();
    this.hole.dispose();
    this.sheet.geometry.dispose();
    this.sheet.material.dispose();
    this.sheet.removeFromParent();
  }
}
