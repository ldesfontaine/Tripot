import * as THREE from "three";
import { FAMILIES, Hk, Hs, KINDS, clearRay, sees, type City, type HumanPose, type Patch } from "@tripot/shared/bernards";

/*
 * Tout ce qui se lit sans texte : cônes de regard découpés par le décor, bulles au-dessus des têtes,
 * flaques, fumées, éclaboussures. Des stocks fixes, remplis à chaque image, un appel de dessin chacun.
 */

export const Icon = { Doubt: 0, Alert: 1, Note: 2, Heart: 3, Sleep: 4, Star: 5, Swirl: 6, Eye: 7, Lock: 8, Bark: 9, Hop: 10, Arrow: 11, Scream: 12, Shrug: 13, Call: 14, Bin: 15,
  /** Familles logées, par taille d'objet : 16 + taille. */
  Worth: 16,
  /** Les mêmes, avec l'amélioration Receleur. */
  WorthDeco: 24 } as const;
const ROWS = 8;

function iconAtlas(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement("canvas");
  c.width = S * 4;
  c.height = S * ROWS;
  const g = c.getContext("2d")!;
  g.lineCap = g.lineJoin = "round";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const cell = (i: number, draw: () => void) => {
    g.save();
    g.translate((i % 4) * S + S / 2, Math.floor(i / 4) * S + S / 2);
    g.strokeStyle = "#1b1026";
    g.fillStyle = "#fff";
    draw();
    g.restore();
  };
  const glyph = (t: string, size = 104) => () => {
    g.font = `800 ${size}px 'Bricolage Grotesque Variable'`;
    g.lineWidth = 20;
    g.strokeText(t, 0, 6);
    g.fillText(t, 0, 6);
  };
  const path = (d: string, w = 14) => () => {
    const p = new Path2D(d);
    g.lineWidth = w;
    g.stroke(p);
    g.fill(p);
  };
  cell(Icon.Doubt, glyph("?"));
  cell(Icon.Alert, glyph("!"));
  cell(Icon.Note, path("M-26 34 a16 13 0 1 0 14 -12 V-40 L34 -50 V18 a16 13 0 1 0 14 -12 V-66 L-26 -52 Z"));
  cell(Icon.Heart, path("M0 44 C-70 0 -48 -48 -18 -42 C-6 -40 0 -28 0 -20 C0 -28 6 -40 18 -42 C48 -48 70 0 0 44 Z"));
  cell(Icon.Sleep, () => {
    for (const [t, x, y, s] of [["z", -30, 24, 54], ["z", 4, -4, 70], ["Z", 38, -30, 60]] as const) {
      g.font = `800 ${s}px 'Bricolage Grotesque Variable'`;
      g.lineWidth = 16;
      g.strokeText(t, x, y);
      g.fillText(t, x, y);
    }
  });
  cell(Icon.Star, path("M0 -48 L14 -16 L48 -14 L21 8 L31 42 L0 22 L-31 42 L-21 8 L-48 -14 L-14 -16 Z"));
  cell(Icon.Swirl, () => {
    g.beginPath();
    for (let a = 0; a < 15; a += 0.2) g.lineTo(Math.cos(a) * a * 3.1, Math.sin(a) * a * 3.1);
    g.lineWidth = 24;
    g.stroke();
    g.strokeStyle = "#fff";
    g.lineWidth = 11;
    g.stroke();
  });
  cell(Icon.Eye, () => {
    path("M-50 0 Q0 -48 50 0 Q0 48 -50 0 Z")();
    g.fillStyle = "#1b1026";
    g.beginPath();
    g.arc(0, 0, 15, 0, 7);
    g.fill();
  });
  cell(Icon.Lock, path("M-30 -6 H-20 V-22 A20 20 0 0 1 20 -22 V-6 H30 V42 H-30 Z M-9 -6 H9 V-22 A9 9 0 0 0 -9 -22 Z"));
  cell(Icon.Bark, () => {
    g.font = "800 42px 'Bricolage Grotesque Variable'";
    g.lineWidth = 18;
    g.strokeText("OUAF", 0, 4);
    g.fillText("OUAF", 0, 4);
  });
  cell(Icon.Hop, () => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      path(`M${Math.cos(a - 0.2) * 20} ${Math.sin(a - 0.2) * 20} L${Math.cos(a) * 54} ${Math.sin(a) * 54} L${Math.cos(a + 0.2) * 20} ${Math.sin(a + 0.2) * 20} Z`, 10)();
    }
  });
  cell(Icon.Arrow, path("M0 46 L-36 2 H-15 V-46 H15 V2 H36 Z"));
  cell(Icon.Scream, glyph("!!", 96));
  cell(Icon.Shrug, glyph("…", 110));
  cell(Icon.Call, glyph("Hé !", 50));
  cell(Icon.Bin, path("M-34 -26 H34 V-38 H-34 Z M-28 -16 L-20 46 H20 L28 -16 Z"));
  FAMILIES.forEach((n, size) => {
    if (!size) return;
    cell(Icon.Worth + size, glyph(String(n), 84));
    cell(Icon.WorthDeco + size, glyph(String(Math.round(n * 1.34)), 84));
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Une flaque vue du dessus : fond sombre, bord clair, un reflet de lampadaire. */
function puddleTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const water = g.createRadialGradient(64, 64, 10, 64, 64, 62);
  water.addColorStop(0, "rgb(70 130 220 / 0.5)");
  water.addColorStop(0.8, "rgb(96 168 240 / 0.55)");
  water.addColorStop(0.93, "rgb(214 240 255 / 0.95)");
  water.addColorStop(1, "rgb(214 240 255 / 0)");
  g.fillStyle = water;
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = "rgb(255 255 255 / 0.85)";
  g.lineWidth = 6;
  g.lineCap = "round";
  g.beginPath();
  g.arc(64, 64, 40, 3.5, 4.5);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const CORNERS = new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]);

/** Panneaux tournés vers la caméra : un stock, des attributs par instance. */
class Boards {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly tint: THREE.InstancedBufferAttribute;
  private readonly extra: THREE.InstancedBufferAttribute;
  n = 0;

  constructor(
    private readonly max: number,
    fragment: string,
    uniforms: Record<string, THREE.IUniform>,
    depthTest: boolean,
  ) {
    this.geo.setAttribute("position", new THREE.BufferAttribute(CORNERS, 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(max * size), size).setUsage(THREE.DynamicDrawUsage);
    this.at = attr(4);
    this.tint = attr(4);
    this.extra = attr(4);
    this.geo.setAttribute("iAt", this.at);
    this.geo.setAttribute("iTint", this.tint);
    this.geo.setAttribute("iExtra", this.extra);
    const mat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthTest,
      depthWrite: false,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 iAt; attribute vec4 iTint; attribute vec4 iExtra; varying vec2 vQ; varying vec4 vTint; varying vec4 vExtra; varying float vSize;
        void main() { vSize = iAt.w; vQ = position.xy + 0.5; vTint = iTint; vExtra = iExtra;
          float a = iExtra.y; vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * iAt.w;
          vec4 v = viewMatrix * vec4(iAt.xyz, 1.0);
          // Les anneaux sont couchés au sol ; tout le reste fait face à la caméra.
          if (iExtra.x > 2.5 && iExtra.x < 3.5 && iExtra.z < -0.5) v = viewMatrix * vec4(iAt.xyz + vec3(q.x, 0.0, -q.y), 1.0); else v.xy += q;
          gl_Position = projectionMatrix * v; }`,
      fragmentShader: fragment,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }

  begin(): void {
    this.n = 0;
  }
  /** `kind`, rotation, et deux valeurs libres. */
  add(x: number, y: number, z: number, size: number, r: number, g: number, b: number, a: number, kind: number, turn = 0, u = 0, v = 0): void {
    if (this.n >= this.max) return;
    this.at.setXYZW(this.n, x, y, z, size);
    this.tint.setXYZW(this.n, r, g, b, a);
    this.extra.setXYZW(this.n, kind, turn, u, v);
    this.n++;
  }
  end(): void {
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) this.at.needsUpdate = this.tint.needsUpdate = this.extra.needsUpdate = true;
  }
  dispose(): void {
    this.geo.dispose();
    this.mesh.material.dispose();
  }
}

const MAX_CONES = 18;
const RAYS = 16;
const MAX_BITS = 420;

interface Bit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  size: number;
  grow: number;
  r: number;
  g: number;
  b: number;
  a: number;
  kind: number;
  turn: number;
  spin: number;
  fall: number;
}

const tint = new THREE.Color();

export class Effects {
  readonly group = new THREE.Group();
  private readonly atlas = iconAtlas();
  private readonly puddle = puddleTexture();
  private readonly bubbles: Boards;
  private readonly bits: Boards;
  private readonly cones: THREE.Mesh;
  private readonly conePos: THREE.BufferAttribute;
  private readonly coneColor: THREE.BufferAttribute;
  private readonly pool: Bit[] = [];
  private readonly live: Bit[] = [];
  private readonly puddles: THREE.InstancedMesh;

  constructor() {
    this.bubbles = new Boards(
      90,
      `uniform sampler2D uAtlas; varying vec2 vQ; varying vec4 vTint; varying vec4 vExtra;
       void main() {
         float i = floor(vExtra.x + 0.5);
         vec2 uv = (vec2(mod(i, 4.0), ${ROWS - 1}.0 - floor(i / 4.0)) + vQ) / vec2(4.0, ${ROWS}.0);
         vec4 t = texture2D(uAtlas, uv);
         if (t.a < 0.02) discard;
         vec3 ink = t.rgb;
         float white = step(0.5, ink.r);
         // Le doute se remplit par le bas.
         vec3 full = mix(vTint.rgb, vec3(1.0), step(vExtra.z, vQ.y) * step(0.001, vExtra.w));
         vec3 c = mix(ink, full, white);
         gl_FragColor = vec4(c * t.a * vTint.a, t.a * vTint.a);
         #include <colorspace_fragment>
       }`,
      { uAtlas: { value: this.atlas } },
      false,
    );
    this.bubbles.mesh.renderOrder = 20;
    this.bits = new Boards(
      MAX_BITS,
      `varying vec2 vQ; varying vec4 vTint; varying vec4 vExtra; varying float vSize;
       void main() {
         vec2 p = vQ * 2.0 - 1.0; float d = length(p); float a = 0.0; float add = 0.0;
         if (vExtra.x < 0.5) a = smoothstep(1.0, 0.25, d) * 0.75;
         else if (vExtra.x < 1.5) { a = smoothstep(1.0, 0.0, d); add = 1.0; }
         else if (vExtra.x < 2.5) a = step(max(abs(p.x), abs(p.y) * 1.7), 0.95);
         else { float w = clamp(0.22 / vSize, 0.012, 0.2); a = smoothstep(1.0, 1.0 - w * 0.5, d) * smoothstep(1.0 - w * 2.0, 1.0 - w, d); }
         a *= vTint.a;
         if (a < 0.004) discard;
         gl_FragColor = vec4(vTint.rgb * a, a * (1.0 - add));
         #include <colorspace_fragment>
       }`,
      {},
      true,
    );
    this.bits.mesh.renderOrder = 10;

    const geo = new THREE.BufferGeometry();
    this.conePos = new THREE.BufferAttribute(new Float32Array(MAX_CONES * RAYS * 9), 3).setUsage(THREE.DynamicDrawUsage);
    this.coneColor = new THREE.BufferAttribute(new Float32Array(MAX_CONES * RAYS * 12), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", this.conePos);
    geo.setAttribute("color", this.coneColor);
    this.cones = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide, fog: false }));
    this.cones.frustumCulled = false;
    this.cones.renderOrder = 2;

    const disc = new THREE.CircleGeometry(1, 22);
    disc.rotateX(-Math.PI / 2);
    this.puddles = new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ map: this.puddle, transparent: true, depthWrite: false }), 10);
    this.puddles.frustumCulled = false;
    this.puddles.renderOrder = 1;
    this.group.add(this.cones, this.puddles, this.bits.mesh, this.bubbles.mesh);
  }

  // --- Regards et bulles ---------------------------------------------------------------------------

  /** Cônes des humains proches, coupés là où le décor les arrête : ce qui est peint est ce qui est vu. */
  drawCones(humans: readonly HumanPose[], city: City, broken: Uint8Array, sight: number, me: { x: number; y: number }, mySlot: number): void {
    const near = humans
      .filter((h) => sees(h.st as never) && KINDS[h.k]!.range > 0 && Math.hypot(h.x - me.x, h.y - me.y) < 16)
      .sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))
      .slice(0, MAX_CONES);
    let v = 0;
    for (const h of near) {
      const k = KINDS[h.k]!;
      const range = k.range * sight * (h.st === Hs.Sit ? 0.6 : h.st === Hs.Chase || h.st === Hs.Search ? 1.25 : 1);
      const hot = h.st === Hs.Chase || h.st === Hs.Grab;
      const mine = h.who === mySlot || h.who < 0;
      const g = hot ? 1 : h.gauge;
      tint.setHex(hot ? 0xff3b3b : g > 0.02 ? 0xffab2e : h.k === Hk.Vigile ? 0xfff0b0 : 0xcfd6ff);
      // Sans post-traitement, les couleurs se mélangent autrement et le cône pâlit : on compense.
      const alpha = (this.sparse ? 1.7 : 1) * ((hot ? 0.36 : g > 0.02 ? 0.2 + g * 0.22 : h.k === Hk.Vigile ? 0.26 : 0.13) * (mine ? 1 : 0.7));
      const half = Math.min(Math.PI, k.half);
      let px = 0;
      let py = 0;
      for (let i = 0; i <= RAYS; i++) {
        const a = h.dir - half + (2 * half * i) / RAYS;
        const d = clearRay(city, h.x, h.y, a, range, broken);
        const x = h.x + Math.cos(a) * d;
        const y = h.y + Math.sin(a) * d;
        if (i > 0) {
          this.conePos.setXYZ(v, h.x, 0.05, -h.y);
          this.conePos.setXYZ(v + 1, px, 0.05, -py);
          this.conePos.setXYZ(v + 2, x, 0.05, -y);
          this.coneColor.setXYZW(v, tint.r, tint.g, tint.b, alpha * 1.25);
          this.coneColor.setXYZW(v + 1, tint.r, tint.g, tint.b, alpha * 0.62);
          this.coneColor.setXYZW(v + 2, tint.r, tint.g, tint.b, alpha * 0.62);
          v += 3;
        }
        px = x;
        py = y;
      }
    }
    this.cones.geometry.setDrawRange(0, v);
    this.cones.visible = v > 0;
    this.conePos.needsUpdate = this.coneColor.needsUpdate = true;
  }

  begin(): void {
    this.bubbles.begin();
  }

  bubble(icon: number, x: number, y: number, z: number, size: number, color: number, fill = 0, gauge = false, turn = 0): void {
    tint.setHex(color);
    this.bubbles.add(x, y, z, size, tint.r, tint.g, tint.b, 1, icon, turn, fill, gauge ? 1 : 0);
  }

  drawPatches(patches: readonly Patch[], now: number): void {
    const m = new THREE.Matrix4();
    let n = 0;
    for (const p of patches) {
      const k = Math.min(1, p.t / 40);
      if (p.k === 0) {
        m.makeScale(0.95 * k, 1, 0.8 * k);
        m.setPosition(p.x, 0.035, -p.y);
        this.puddles.setMatrixAt(n++, m);
      } else if (this.live.length < MAX_BITS - 60 && Math.random() < 0.5) {
        const a = Math.random() * 6.28;
        const r = Math.random() * 2.6;
        this.emit({ x: p.x + Math.cos(a) * r, y: 0.2 + Math.random() * 0.8, z: -p.y + Math.sin(a) * r, vy: 0.35, life: 1500, size: 1.5, grow: 1.1, color: 0xb8aecb, a: 0.5 });
      }
    }
    void now;
    this.puddles.count = n;
    this.puddles.visible = n > 0;
    if (n) this.puddles.instanceMatrix.needsUpdate = true;
  }

  // --- Particules --------------------------------------------------------------------------------------

  emit(o: { x: number; y: number; z: number; vx?: number; vy?: number; vz?: number; life: number; size: number; grow?: number; color: number; a?: number; kind?: number; spin?: number; fall?: number }): void {
    if (this.live.length >= MAX_BITS || (this.sparse && Math.random() < 0.5)) return;
    const b = this.pool.pop() ?? ({} as Bit);
    tint.setHex(o.color);
    Object.assign(b, { x: o.x, y: o.y, z: o.z, vx: o.vx ?? 0, vy: o.vy ?? 0, vz: o.vz ?? 0, life: o.life, max: o.life, size: o.size, grow: o.grow ?? 0, r: tint.r, g: tint.g, b: tint.b, a: o.a ?? 1, kind: o.kind ?? 0, turn: Math.random() * 6.28, spin: o.spin ?? 0, fall: o.fall ?? 0 });
    this.live.push(b);
  }

  /** Gerbe : poussière, étincelles, confettis, gouttes. */
  burst(x: number, y: number, z: number, n: number, o: { speed: number; up?: number; life: number; size: number; colors: number[]; kind?: number; fall?: number; grow?: number; a?: number }): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = o.speed * (0.4 + Math.random() * 0.6);
      this.emit({ x, y, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: (o.up ?? 2) * (0.5 + Math.random() * 0.7), life: o.life * (0.6 + Math.random() * 0.4), size: o.size * (0.6 + Math.random() * 0.6), color: o.colors[i % o.colors.length]!, spin: (Math.random() - 0.5) * 10, ...(o.kind !== undefined ? { kind: o.kind } : {}), ...(o.fall !== undefined ? { fall: o.fall } : {}), ...(o.grow !== undefined ? { grow: o.grow } : {}), ...(o.a !== undefined ? { a: o.a } : {}) });
    }
  }

  ring(x: number, y: number, z: number, radius: number, color: number, life = 500): void {
    this.emit({ x, y, z, life, size: 0.4, grow: (radius * 2) / (life / 1000), color, kind: 3, a: 0.7 });
  }

  /** Cran bas : sans post-traitement, et moitié moins de particules. */
  sparse = false;

  rain(cx: number, cz: number, n: number): void {
    for (let i = 0; i < n; i++) this.emit({ x: cx + (Math.random() - 0.5) * 34, y: 9 + Math.random() * 3, z: cz + (Math.random() - 0.5) * 26, vy: -19, vx: -1.5, life: 480, size: 0.07, color: 0xa9c4ff, a: 0.75, kind: 1 });
  }

  end(dt: number): void {
    const s = dt / 1000;
    this.bits.begin();
    for (let i = this.live.length - 1; i >= 0; i--) {
      const b = this.live[i]!;
      b.life -= dt;
      if (b.life <= 0) {
        this.live[i] = this.live[this.live.length - 1]!;
        this.live.pop();
        this.pool.push(b);
        continue;
      }
      b.vy -= b.fall * s;
      b.x += b.vx * s;
      b.y += b.vy * s;
      b.z += b.vz * s;
      if (b.fall && b.y < 0.05) {
        b.y = 0.05;
        b.vx *= 0.7;
        b.vz *= 0.7;
        b.vy *= -0.3;
      }
      b.size += b.grow * s;
      b.turn += b.spin * s;
      const k = b.life / b.max;
      this.bits.add(b.x, b.y, b.z, b.size, b.r, b.g, b.b, b.a * (b.kind === 2 ? Math.min(1, k * 4) : k), b.kind, b.turn, b.kind === 3 ? -1 : 0);
    }
    this.bits.end();
    this.bubbles.end();
  }

  dispose(): void {
    this.bubbles.dispose();
    this.bits.dispose();
    this.cones.geometry.dispose();
    (this.cones.material as THREE.Material).dispose();
    this.puddles.geometry.dispose();
    (this.puddles.material as THREE.Material).dispose();
    this.puddles.dispose();
    this.atlas.dispose();
    this.puddle.dispose();
  }
}
