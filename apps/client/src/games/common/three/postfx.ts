import * as THREE from "three";
import type { Backdrop } from "./backdrop.js";
import { SANE } from "../matter/sane.glsl.js";

/*
 * Chaîne de post-traitement, volontairement courte :
 *   scène (HDR, MSAA ×4, profondeur) → occlusion ambiante (demi-résolution, floutée)
 *   → halo discret des hautes lumières (quart de résolution)
 *   → image finale : occlusion, profondeur de champ légère, halo, tone mapping neutre, vignette.
 * Le tone mapping « neutre » garde les couleurs des joueurs et des quartiers fidèles à l'interface.
 * Un pixel qui n'est pas un nombre (sane.glsl.ts) n'entre ni dans le halo ni dans l'image finale : seul, il ferait une tache.
 * Décor gardé (backdrop.ts) : la scène se réduit à ce qui vit, et l'occlusion ne se refait que dans la zone de l'eau.
 */

export const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const DEPTH = /* glsl */ `
uniform sampler2D tDepth;
uniform float near;
uniform float far;
float viewDepth(vec2 uv) {
  float z = texture2D(tDepth, uv).x * 2.0 - 1.0;
  return 2.0 * near * far / (far + near - z * (far - near));
}`;

const AO_FRAG = /* glsl */ `
varying vec2 vUv;
uniform vec2 size;
/** Projection : (échelle x, échelle y, décalage x, décalage y) ; le plateau peut être décentré. */
uniform vec4 proj;
${DEPTH}
// Toujours au centre d'un pixel de la profondeur : lue à la frontière de deux pixels, elle bascule de l'un à l'autre
// selon l'arrondi, et des lignes sombres apparaissent de près.
vec3 viewPos(vec2 at) {
  vec2 full = vec2(textureSize(tDepth, 0));
  vec2 uv = (floor(at * full) + 0.5) / full;
  float d = viewDepth(uv);
  return vec3((uv * 2.0 - 1.0 + proj.zw) / proj.xy * d, -d);
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec2 px = 1.0 / size;
  // Le centre d'un pixel de demi-résolution tombe entre quatre pixels : on prend franchement l'un d'eux.
  vec2 here = vUv + px * 0.25;
  vec3 p = viewPos(here);
  if (-p.z > far * 0.9) { gl_FragColor = vec4(1.0); return; }
  // Normale reconstruite du côté où la profondeur varie le moins (pas de liseré aux silhouettes).
  vec3 r = viewPos(here + vec2(px.x, 0.0)) - p;
  vec3 l = p - viewPos(here - vec2(px.x, 0.0));
  vec3 u = viewPos(here + vec2(0.0, px.y)) - p;
  vec3 d = p - viewPos(here - vec2(0.0, px.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  float radius = 0.55;
  // Tout près de la caméra, quatorze points ne couvrent plus un grand rayon : on le borne, sinon des rayures paraissent.
  float screenR = min(0.13, radius * proj.y / -p.z * 0.5);
  float spin = ign(gl_FragCoord.xy) * 6.2831853;
  float occ = 0.0;
  const int N = 14;
  for (int i = 0; i < N; i++) {
    float t = (float(i) + 0.5) / float(N);
    float a = spin + float(i) * 2.3999632;
    vec2 o = vec2(cos(a), sin(a)) * t * screenR;
    vec3 v = viewPos(here + vec2(o.x * size.y / size.x, o.y)) - p;
    float vv = dot(v, v);
    float vn = dot(v, n) - 0.012;
    float f = max(radius * radius - vv, 0.0);
    occ += f * f * f * max(vn / (vv + 0.01), 0.0);
  }
  float ao = max(0.0, 1.0 - occ * 5.0 / (pow(radius, 6.0) * float(N)) * radius);
  // Un pilier collé à la caméra n'a pas de creux à montrer, seulement des artefacts.
  ao = mix(1.0, ao, smoothstep(0.8, 2.6, -p.z));
  gl_FragColor = vec4(ao, ao, ao, 1.0);
}`;

const AO_BLUR_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tAo;
uniform vec2 size;
${DEPTH}
void main() {
  float c = viewDepth(vUv);
  float sum = 0.0;
  float w = 0.0;
  for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
    vec2 uv = vUv + vec2(float(x), float(y)) / size;
    float k = exp(-abs(viewDepth(uv) - c) * 6.0);
    sum += texture2D(tAo, uv).x * k;
    w += k;
  }
  gl_FragColor = vec4(vec3(sum / w), 1.0);
}`;

const BLOOM_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform vec2 dir;
uniform float threshold;
${SANE}
void main() {
  vec3 sum = vec3(0.0);
  float w = 0.0;
  for (int i = -6; i <= 6; i++) {
    float k = exp(-float(i * i) / 14.0);
    vec3 c = min(sane(texture2D(tColor, vUv + dir * float(i)).rgb), vec3(12.0));
    sum += max(c - threshold, 0.0) * k;
    w += k;
  }
  gl_FragColor = vec4(sum / w, 1.0);
}`;

/** La lumière dans l'air, tirée à un pas près d'un pixel à l'autre : seize voisins lui rendent sa douceur, sans passer d'un premier plan au fond. */
const AIR_BLUR_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tAir;
uniform vec2 size;
${DEPTH}
void main() {
  float c = viewDepth(vUv);
  vec3 sum = vec3(0.0); float w = 0.0;
  for (int x = 0; x < 4; x++) for (int y = 0; y < 4; y++) {
    vec2 uv = vUv + (vec2(float(x), float(y)) - 1.5) / size;
    float k = 0.02 + exp(-abs(viewDepth(uv) - c) * 1.5);
    sum += texture2D(tAir, uv).rgb * k; w += k;
  }
  gl_FragColor = vec4(sum / w, 1.0);
}`;

/** Étalonnage d'une couleur prête pour l'écran : contraste (x), teintes des ombres et des lumières (y). Aussi pour ce qui se dessine sans cette chaîne. */
export const GRADE = /* glsl */ `
vec3 graded(vec3 col, vec2 k, vec3 cool, vec3 warm) {
  float grey = dot(col, vec3(0.3, 0.55, 0.15));
  // Les ombres d'un côté, les lumières de l'autre ; le milieu et les noirs ne bougent pas.
  col += (cool * (1.0 - smoothstep(0.05, 0.42, grey)) + warm * smoothstep(0.3, 0.85, grey)) * k.y * grey;
  vec3 s = clamp(col, 0.0, 1.0);
  return mix(col, s * s * (3.0 - 2.0 * s) * 0.55 + s * 0.45 + 0.35 * s * (1.0 - s) * (1.0 - s), k.x);
}`;

const FINAL_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tAo;
uniform sampler2D tBloom;
uniform sampler2D tAir;
uniform float airOn;
uniform vec2 size;
uniform float focus;
uniform float aperture;
uniform float maxBlur;
uniform vec3 shade;
uniform float exposure;
/** Étalonnage : contraste, force des teintes, grain. Zéro : rien. */
uniform vec3 grade; uniform vec3 cool; uniform vec3 warm; uniform float grained;
${GRADE}
${DEPTH}
${SANE}
float coc(float d) { return clamp((d - focus) / d * aperture, -1.0, 1.0) * maxBlur; }
/** La couleur ici ; un pixel fautif prend celle de ses voisins sains. */
vec3 colorAt(vec2 uv) {
  vec3 c = texture2D(tColor, uv).rgb;
  if (!sick(c)) return c;
  vec3 sum = vec3(0.0); float w = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
    vec3 b = texture2D(tColor, uv + vec2(float(x), float(y)) / size).rgb;
    if (!sick(b)) { sum += b; w += 1.0; }
  }
  return sum / max(w, 1.0);
}
vec3 lit(vec2 uv) { float ao = texture2D(tAo, uv).x; return colorAt(uv) * mix(shade, vec3(1.0), ao); }
// Khronos PBR Neutral : compresse les hautes lumières sans décaler les teintes.
vec3 neutral(vec3 c) {
  float x = min(c.r, min(c.g, c.b));
  float o = x < 0.08 ? x - 6.25 * x * x : 0.04;
  c -= o;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < 0.76) return c;
  float np = 1.0 - 0.0576 / (peak + 0.24 - 0.76);
  c *= np / peak;
  float g = 1.0 - 1.0 / (0.15 * (peak - np) + 1.0);
  return mix(c, vec3(np), g);
}
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  float d = viewDepth(vUv);
  float c0 = abs(coc(d));
  vec3 col = lit(vUv);
  if (maxBlur > 0.0) {
    vec3 sum = col;
    float w = 1.0;
    const int N = 20;
    for (int i = 0; i < N; i++) {
      float r = sqrt((float(i) + 0.5) / float(N)) * maxBlur;
      float a = float(i) * 2.3999632;
      vec2 uv = vUv + vec2(cos(a), sin(a)) * r / size;
      float ds = viewDepth(uv);
      float cs = abs(coc(ds));
      // Un premier plan net ne bave pas sur le fond flou, et inversement.
      if (ds > d) cs = min(cs, c0);
      float k = smoothstep(r - 1.0, r + 1.0, cs);
      sum += lit(uv) * k;
      w += k;
    }
    col = sum / w;
  }
  if (airOn > 0.5) col += texture2D(tAir, vUv).rgb;
  col += texture2D(tBloom, vUv).rgb * 0.35;
  vec2 q = vUv - 0.5;
  col *= 1.0 - dot(q, q) * 0.55;
  col = srgb(neutral(col * exposure));
  col = graded(col, grade.xy, cool, warm);
  col += grained * (grain(gl_FragCoord.xy + grade.z) - 0.5) * (1.0 / 255.0 + 0.022 * min(1.0, grade.z) * (1.0 - dot(col, vec3(0.3, 0.55, 0.15))));
  gl_FragColor = vec4(col, 1.0);
}`;

/** Copie d'une image avec sa profondeur. */
const KEEP_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tDepth;
void main() { gl_FragColor = texture2D(tColor, vUv); gl_FragDepth = texture2D(tDepth, vUv).x; }`;

/** Teintes d'étalonnage : ombres un peu froides, lumières ambrées. */
export const COOL = new THREE.Vector3(-0.01, 0, 0.05);
export const WARM = new THREE.Vector3(0.1, 0.03, -0.08);

/**
 * Ouverture en dessous de laquelle tout est net. En vue d'ensemble (0,1), le flou calculé ne dépassait pas un quart de pixel : invisible, et c'était
 * pourtant plus de la moitié des lectures d'image de la carte graphique.
 */
const SHARP = 0.11;

type Uniforms = Record<string, THREE.IUniform>;

export class PostFx {
  private readonly scenePass: THREE.WebGLRenderTarget;
  private readonly ao: THREE.WebGLRenderTarget;
  private readonly aoBlur: THREE.WebGLRenderTarget;
  private readonly bloomA: THREE.WebGLRenderTarget;
  private readonly bloomB: THREE.WebGLRenderTarget;
  /** La lumière dans l'air, à moitié de la taille ; un pixel tant que personne n'en donne. */
  private readonly airA: THREE.WebGLRenderTarget;
  private readonly airB: THREE.WebGLRenderTarget;
  /** Ce qui la dessine (theheist/light/haze.ts), ou rien. Attend `tDepth`, `uUnproject`, `uEye`. */
  air: THREE.ShaderMaterial | null = null;
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mats: Record<"ao" | "aoBlur" | "bloom" | "final" | "keep" | "airBlur", THREE.ShaderMaterial>;
  private readonly size = new THREE.Vector2(1, 1);
  /** Teinte des creux (occlusion) : prune par défaut, à changer selon le lieu. */
  readonly shade = new THREE.Vector3(0.3, 0.2, 0.3);
  /** Étalonnage : contraste, teintes, grain (le grain change avec ce nombre). */
  readonly grade = new THREE.Vector3(0, 0, 0);
  readonly cool = COOL.clone();
  readonly warm = WARM.clone();
  /** Distance de mise au point et ouverture (0 = tout net). */
  focus = 10;
  aperture = 0;
  /** Où poser l'image finie : l'écran (null), ou une image qu'on agrandira. Le grain se pose alors à l'agrandissement. */
  out: THREE.WebGLRenderTarget | null = null;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.scenePass = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture: depth });
    const plain = (type: THREE.TextureDataType) => new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false });
    this.ao = plain(THREE.UnsignedByteType);
    this.aoBlur = plain(THREE.UnsignedByteType);
    this.bloomA = plain(THREE.HalfFloatType);
    this.bloomB = plain(THREE.HalfFloatType);
    this.airA = plain(THREE.HalfFloatType);
    this.airB = plain(THREE.HalfFloatType);
    const mat = (fragmentShader: string, uniforms: Uniforms) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    const depthU = (): Uniforms => ({ tDepth: { value: depth }, near: { value: 0.1 }, far: { value: 100 } });
    this.mats = {
      ao: mat(AO_FRAG, { ...depthU(), size: { value: new THREE.Vector2() }, proj: { value: new THREE.Vector4() } }),
      aoBlur: mat(AO_BLUR_FRAG, { ...depthU(), tAo: { value: this.ao.texture }, size: { value: new THREE.Vector2() } }),
      airBlur: mat(AIR_BLUR_FRAG, { ...depthU(), tAir: { value: this.airA.texture }, size: { value: new THREE.Vector2() } }),
      bloom: mat(BLOOM_FRAG, { tColor: { value: null }, dir: { value: new THREE.Vector2() }, threshold: { value: 1 } }),
      final: mat(FINAL_FRAG, {
        ...depthU(),
        tColor: { value: this.scenePass.texture },
        tAo: { value: this.aoBlur.texture },
        tBloom: { value: this.bloomB.texture },
        tAir: { value: this.airB.texture },
        airOn: { value: 0 },
        size: { value: new THREE.Vector2() },
        focus: { value: 10 },
        aperture: { value: 0 },
        maxBlur: { value: 0 },
        shade: { value: this.shade },
        exposure: { value: 1 },
        grade: { value: this.grade },
        grained: { value: 1 },
        cool: { value: this.cool },
        warm: { value: this.warm },
      }),
      keep: new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: KEEP_FRAG, uniforms: { tColor: { value: this.scenePass.texture }, tDepth: { value: depth } }, depthFunc: THREE.AlwaysDepth, blending: THREE.NoBlending, toneMapped: false }),
    };
    // Un seul triangle qui couvre l'écran.
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(geo, this.mats.final);
    this.quad.frustumCulled = false;
  }

  setSize(w: number, h: number): void {
    this.size.set(w, h);
    this.scenePass.setSize(w, h);
    const half = [Math.ceil(w / 2), Math.ceil(h / 2)] as const;
    const quarter = [Math.ceil(w / 4), Math.ceil(h / 4)] as const;
    this.ao.setSize(...half);
    this.aoBlur.setSize(...half);
    this.bloomA.setSize(...quarter);
    this.bloomB.setSize(...quarter);
    this.mats.ao.uniforms.size!.value.set(...half);
    this.mats.aoBlur.uniforms.size!.value.set(...half);
    this.mats.final.uniforms.size!.value.set(w, h);
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.ortho);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    this.shoot(scene, camera);
    this.occlude(camera);
    this.breathe(camera);
    this.finish();
  }

  private breathe(camera: THREE.PerspectiveCamera): void {
    const { air, airA, airB } = this;
    this.mats.final.uniforms.airOn!.value = air ? 1 : 0;
    if (!air) return;
    const [w, h] = [Math.ceil(this.size.x / 2), Math.ceil(this.size.y / 2)];
    if (airA.width !== w || airA.height !== h) airA.setSize(w, h), airB.setSize(w, h);
    const b = this.mats.airBlur.uniforms;
    b.size!.value.set(w, h);
    b.near!.value = camera.near;
    b.far!.value = camera.far;
    air.uniforms.tDepth!.value = this.scenePass.depthTexture;
    air.uniforms.uUnproject!.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    air.uniforms.uEye!.value.setFromMatrixPosition(camera.matrixWorld);
    this.pass(air, airA);
    this.pass(this.mats.airBlur, airB);
  }

  /** Photographie le décor, occlusion comprise ; `renderKept` s'en sert ensuite. */
  capture(scene: THREE.Scene, camera: THREE.PerspectiveCamera, backdrop: Backdrop): void {
    backdrop.capture(camera, this.size.x, this.size.y, false, (film) => {
      this.shoot(scene, camera);
      this.pass(this.mats.keep, film);
    });
    this.occlude(camera);
  }

  /** L'image, décor gardé : seul ce qui vit se redessine. */
  renderKept(scene: THREE.Scene, camera: THREE.PerspectiveCamera, backdrop: Backdrop): void {
    backdrop.live(camera, () => this.shoot(scene, camera));
    this.occlude(camera, backdrop.area);
    this.finish();
  }

  private shoot(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    this.renderer.setRenderTarget(this.scenePass);
    this.renderer.render(scene, camera);
  }

  /** `area` : la seule partie de l'image à refaire ; le reste garde l'occlusion d'avant. */
  private occlude(camera: THREE.PerspectiveCamera, area?: THREE.Vector4): void {
    for (const t of [this.ao, this.aoBlur]) {
      t.scissorTest = !!area;
      if (area) t.scissor.set(Math.floor(area.x * t.width), Math.floor(area.y * t.height), Math.ceil(area.z * t.width), Math.ceil(area.w * t.height));
    }
    for (const m of [this.mats.ao, this.mats.aoBlur, this.mats.final]) {
      m.uniforms.near!.value = camera.near;
      m.uniforms.far!.value = camera.far;
    }
    const e = camera.projectionMatrix.elements;
    this.mats.ao.uniforms.proj!.value.set(e[0], e[5], e[8], e[9]);
    this.pass(this.mats.ao, this.ao);
    this.pass(this.mats.aoBlur, this.aoBlur);
  }

  private finish(): void {
    const b = this.mats.bloom.uniforms;
    b.tColor!.value = this.scenePass.texture;
    b.threshold!.value = 1.1;
    b.dir!.value.set(4 / this.size.x, 0);
    this.pass(this.mats.bloom, this.bloomA);
    b.tColor!.value = this.bloomA.texture;
    b.threshold!.value = 0;
    b.dir!.value.set(0, 4 / this.size.y);
    this.pass(this.mats.bloom, this.bloomB);
    const f = this.mats.final.uniforms;
    f.exposure!.value = this.renderer.toneMappingExposure;
    f.focus!.value = this.focus;
    f.aperture!.value = this.aperture;
    f.maxBlur!.value = this.aperture > SHARP ? this.size.y / 150 : 0;
    f.grained!.value = this.out ? 0 : 1;
    this.pass(this.mats.final, this.out);
  }

  dispose(): void {
    for (const t of [this.scenePass, this.ao, this.aoBlur, this.bloomA, this.bloomB, this.airA, this.airB]) t.dispose();
    this.scenePass.depthTexture?.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
    this.quad.geometry.dispose();
  }
}
