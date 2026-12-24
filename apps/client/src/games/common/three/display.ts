import * as THREE from "three";

/*
 * De la scène à l'écran. La scène se dessine à la taille que la carte graphique tient (quality/), sur une image à part ; elle est ensuite agrandie, une
 * fois, à la pleine finesse de la dalle. Le navigateur sait étirer, mais il étale : ici, l'agrandissement garde les bords nets, sans liseré.
 * Une carte au plus léger n'y a pas droit, cette passe coûterait autant que la scène : l'image reste à sa taille, et le navigateur l'étire.
 *
 * L'image à part porte aussi l'anticrénelage : le canvas n'en demande donc pas, et ne paie pas deux fois quand le post-traitement a le sien.
 */

/** Pixels de l'écran remplis au plus. */
const MOST = 9_000_000;
/** À ce point de la pleine finesse, agrandir ne se verrait pas. */
const NEAR = 0.97;

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const COPY = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tImage;
void main() { gl_FragColor = vec4(texture2D(tImage, vUv).rgb, 1.0); }`;

/**
 * Interpolation cubique, neuf points lus en cinq fois ; `SNAP` règle la raideur des bords (0,5 : Catmull-Rom). Un bord trop raide dépasse de chaque côté et
 * laisse un liseré : le résultat reste donc entre le plus sombre et le plus clair des quatre points qui l'entourent, à un rien près.
 */
export const GROW = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tImage;
uniform vec2 size;
uniform float grain;
const float SNAP = 0.75;
const float SLACK = 0.12;
vec3 at(ivec2 p) { return texelFetch(tImage, clamp(p, ivec2(0), ivec2(size) - 1), 0).rgb; }
float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 p = vUv * size - 0.5;
  vec2 b = floor(p);
  vec2 f = p - b;
  vec2 g = 1.0 - f;
  vec2 w0 = -SNAP * f * g * g;
  vec2 w3 = -SNAP * g * f * f;
  vec2 w1 = 1.0 - f * f * ((3.0 - SNAP) - (2.0 - SNAP) * f);
  vec2 w2 = 1.0 - g * g * ((3.0 - SNAP) - (2.0 - SNAP) * g);
  vec2 mid = w1 + w2;
  vec2 c = (b + 0.5 + w2 / mid) / size;
  vec2 lo = (b - 0.5) / size;
  vec2 hi = (b + 2.5) / size;
  vec3 sum = texture2D(tImage, c).rgb * (mid.x * mid.y)
    + texture2D(tImage, vec2(c.x, lo.y)).rgb * (mid.x * w0.y) + texture2D(tImage, vec2(c.x, hi.y)).rgb * (mid.x * w3.y)
    + texture2D(tImage, vec2(lo.x, c.y)).rgb * (w0.x * mid.y) + texture2D(tImage, vec2(hi.x, c.y)).rgb * (w3.x * mid.y);
  vec3 col = sum / (mid.x * mid.y + mid.x * (w0.y + w3.y) + mid.y * (w0.x + w3.x));
  ivec2 i = ivec2(b);
  vec3 n0 = at(i); vec3 n1 = at(i + ivec2(1, 0)); vec3 n2 = at(i + ivec2(0, 1)); vec3 n3 = at(i + 1);
  vec3 low = min(min(n0, n1), min(n2, n3));
  vec3 high = max(max(n0, n1), max(n2, n3));
  vec3 room = (high - low) * SLACK;
  col = clamp(col, low - room, high + room);
  // Le grain se pose ici, au pixel de l'écran : agrandi avec l'image, il ferait des taches.
  col += (noise(gl_FragCoord.xy + grain) - 0.5) * (1.0 / 255.0 + 0.022 * min(1.0, grain) * (1.0 - dot(col, vec3(0.3, 0.55, 0.15))));
  gl_FragColor = vec4(col, 1.0);
}`;

/** Où chaque rendu dessine en ce moment : ce qui lit la place d'un pixel (gl_FragCoord) doit connaître la taille de la scène, pas celle du canvas. */
const sizes = new WeakMap<THREE.WebGLRenderer, THREE.Vector2>();
export function sceneSize(renderer: THREE.WebGLRenderer, out: THREE.Vector2): THREE.Vector2 {
  const known = sizes.get(renderer);
  return known ? out.copy(known) : renderer.getDrawingBufferSize(out);
}

export class Display {
  /** Taille de la scène, en pixels. */
  readonly size = new THREE.Vector2(1, 1);
  /** Vrai : la scène est plus petite que l'écran, et agrandie proprement. */
  growing = false;
  private readonly screen = new THREE.Vector2(0, 0);
  /** La scène telle que l'écran la montrerait, tons et couleurs compris, lissée. Pour qui n'a pas de post-traitement. */
  private plain: THREE.WebGLRenderTarget | null = null;
  /** La sortie du post-traitement, quand il reste à l'agrandir. */
  private finished: THREE.WebGLRenderTarget | null = null;
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly copy: THREE.ShaderMaterial;
  private readonly grow: THREE.ShaderMaterial;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
    this.copy = mat(COPY, { tImage: { value: null } });
    this.grow = mat(GROW, { tImage: { value: null }, size: { value: this.size }, grain: { value: 0 } });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(geo, this.copy);
    this.quad.frustumCulled = false;
    sizes.set(renderer, this.size);
  }

  /** `w`, `h` : place dans la page ; `pixels` : ceux de la scène, au plus ; `clean` : agrandir nous-mêmes. */
  fit(w: number, h: number, pixels: number, clean: boolean): void {
    const full = Math.min(window.devicePixelRatio || 1, Math.sqrt(MOST / (w * h)));
    const ratio = Math.min(full, Math.sqrt(pixels / (w * h)));
    const whole = ratio >= full * NEAR;
    this.growing = clean && !whole;
    const shown = whole || this.growing ? full : ratio;
    const { renderer, screen } = this;
    const el = renderer.domElement;
    // Redonner sa taille à un canvas l'efface : seulement si elle change.
    if (renderer.getPixelRatio() !== shown || el.style.width !== `${w}px` || el.style.height !== `${h}px` || !screen.x) {
      renderer.setPixelRatio(shown);
      renderer.setSize(w, h, false);
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      renderer.getDrawingBufferSize(screen);
    }
    if (this.growing) this.size.set(Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(h * ratio)));
    else this.size.copy(screen);
    if (!this.growing) this.finished?.dispose(), (this.finished = null);
  }

  /** Part de la finesse de l'écran, en longueur : 1, un pixel calculé pour un pixel de la dalle. */
  get scale(): number {
    const { clientWidth: w } = this.renderer.domElement;
    return w ? Math.min(1, this.size.x / (w * (window.devicePixelRatio || 1))) : 1;
  }

  /** Où dessiner une scène sans post-traitement ; `show` la met ensuite à l'écran. */
  scene(): THREE.WebGLRenderTarget {
    if (!this.plain) {
      this.plain = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace, internalFormat: "RGBA8", samples: 4, resolveDepthBuffer: false });
      // Three.js ne traite comme l'écran que les cibles de la réalité virtuelle : mêmes tons, mêmes couleurs, mêmes programmes.
      (this.plain as THREE.WebGLRenderTarget & { isXRRenderTarget?: boolean }).isXRRenderTarget = true;
    }
    this.plain.setSize(this.size.x, this.size.y);
    return this.plain;
  }

  /** Où le post-traitement pose son image finie : l'écran, ou l'image à agrandir. */
  after(): THREE.WebGLRenderTarget | null {
    if (!this.growing) return null;
    this.finished ??= new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType, depthBuffer: false });
    this.finished.setSize(this.size.x, this.size.y);
    return this.finished;
  }

  /** Met cette image à l'écran. `grain` : celui de l'étalonnage, 0 pour aucun. */
  show(image: THREE.WebGLRenderTarget, grain = 0): void {
    const mat = this.growing ? this.grow : this.copy;
    mat.uniforms.tImage!.value = image.texture;
    if (this.growing) mat.uniforms.grain!.value = grain;
    this.quad.material = mat;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quad, this.ortho);
  }

  /** Le post-traitement a pris la suite : l'image sans lui ne sert plus. */
  drop(): void {
    this.plain?.dispose();
    this.plain = null;
  }

  dispose(): void {
    this.drop();
    this.finished?.dispose();
    this.finished = null;
    this.copy.dispose();
    this.grow.dispose();
    this.quad.geometry.dispose();
    sizes.delete(this.renderer);
  }
}
