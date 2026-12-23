import * as THREE from "three";
import { MEUBLES } from "./coin.js";

/*
 * Étude 3D : les décalques. Gravures, ronds de verre, crasse au pied des murs, usure du passage : des rectangles collés à 0,5 mm, qui
 * multiplient ce qu'ils couvrent. Pas de lumière à calculer, donc rien à accorder : dans le noir, ils s'éteignent avec le reste.
 * Une seule image, un seul appel de dessin pour tout le lieu.
 */
type V3 = [number, number, number];
interface Colle {
  /** Milieu, vers la droite du motif, vers son haut : repère des règles (x est, y nord, z haut), en mètres. */
  at: V3;
  u: V3;
  v: V3;
  motif: keyof typeof MOTIFS;
  force?: number;
}
const N = 1024;
/** Place de chaque motif dans l'image : x, y, largeur, hauteur. */
const MOTIFS = { cadran: [0, 0, 256, 256], plaque: [256, 0, 512, 98], rond: [256, 98, 158, 158], trace: [512, 256, 512, 512], crasse: [0, 768, 1024, 256], rayures: [0, 256, 512, 512] } as const;

function image(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, N, N);
  let s = 11;
  const h = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  const dans = (m: keyof typeof MOTIFS, f: (w: number, h: number) => void): void => {
    const [x, y, w, k] = MOTIFS[m];
    g.save();
    g.beginPath();
    g.rect(x, y, w, k);
    g.clip();
    g.translate(x, y);
    f(w, k);
    g.restore();
  };
  dans("cadran", (w) => {
    g.translate(w / 2, w / 2);
    g.fillStyle = g.strokeStyle = "#1a1410";
    for (let i = 0; i < 100; i++) {
      g.save();
      g.rotate((i / 100) * Math.PI * 2);
      const long = i % 10 ? (i % 5 ? 6 : 10) : 15;
      g.fillRect(-0.9, -w * 0.485, i % 10 ? 1.3 : 2.6, long);
      if (i % 10 === 0) (g.font = "700 17px system-ui, sans-serif"), (g.textAlign = "center"), g.fillText(String(i), 0, -w * 0.485 + 32);
      g.restore();
    }
  });
  dans("plaque", (w, k) => {
    g.strokeStyle = g.fillStyle = "#20160c";
    g.lineWidth = 2.5;
    g.strokeRect(9, 9, w - 18, k - 18);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "700 38px Georgia, 'Times New Roman', serif";
    g.fillText("MAISON TRIPOT", w / 2, k * 0.40);
    g.font = "italic 21px Georgia, 'Times New Roman', serif";
    g.fillText("salle privée, coffret nº 7", w / 2, k * 0.72);
  });
  dans("rond", (w) => {
    g.translate(w / 2, w / 2);
    for (let i = 0; i < 260; i++) {
      const a = h() * Math.PI * 2;
      const l = 0.05 + h() * 0.5;
      g.strokeStyle = `rgba(70,48,34,${0.05 + 0.10 * Math.abs(Math.sin(a * 1.5))})`;
      g.lineWidth = 1 + h() * 4;
      g.beginPath();
      g.arc((h() - 0.5) * 2, (h() - 0.5) * 2, w * 0.40 + (h() - 0.5) * 3, a, a + l);
      g.stroke();
    }
  });
  dans("trace", (w) => {
    // Le passage ternit le sol : une ellipse sale, sans bord.
    for (let i = 0; i < 900; i++) {
      const [a, r] = [h() * Math.PI * 2, Math.sqrt(h()) * w * 0.42];
      const [x, y, t] = [w / 2 + Math.cos(a) * r, w / 2 + Math.sin(a) * r * 0.8, 14 + h() * 46];
      const q = g.createRadialGradient(x, y, 0, x, y, t);
      q.addColorStop(0, `rgba(66,52,44,${0.030 * (1 - r / (w * 0.42))})`);
      q.addColorStop(1, "rgba(66,52,44,0)");
      g.fillStyle = q;
      g.fillRect(x - t, y - t, t * 2, t * 2);
    }
  });
  dans("crasse", (w, k) => {
    const q = g.createLinearGradient(0, k, 0, 0);
    q.addColorStop(0, "rgba(38,28,22,.62)");
    q.addColorStop(0.18, "rgba(48,36,28,.26)");
    q.addColorStop(1, "rgba(48,36,28,0)");
    g.fillStyle = q;
    g.fillRect(0, 0, w, k);
    for (let i = 0; i < 240; i++) {
      const [x, l] = [h() * w, k * (0.1 + h() * h() * 0.75)];
      g.fillStyle = `rgba(52,40,30,${0.02 + h() * 0.05})`;
      for (const d of [-w, 0, w]) g.fillRect(x + d, k - l, 2 + h() * 16, l);
    }
  });
  dans("rayures", (w) => {
    for (let i = 0; i < 90; i++) {
      const [x, y, a, l] = [w * (0.1 + 0.8 * h()), w * (0.1 + 0.8 * h()), (h() - 0.5) * 1.2, 20 + h() * h() * 190];
      g.strokeStyle = `rgba(60,50,44,${0.06 + h() * 0.18})`;
      g.lineWidth = 0.6 + h() * 1.6;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5 + (h() - 0.5) * 14, x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
  });
  return c;
}

function colles(): Colle[] {
  const out: Colle[] = [];
  const e = 0.0025;
  // Au pied des quatre murs, au-dessus de la plinthe, sur le papier au-dessus de la cimaise, et dans les angles du sol.
  for (let k = 0; k < 6; k++) {
    out.push({ at: [1.5 + k, 7 - e, 0.32], u: [0.5, 0, 0], v: [0, 0, 0.23], motif: "crasse", force: 0.8 }, { at: [7 - e, 1.5 + k, 0.32], u: [0, -0.5, 0], v: [0, 0, 0.23], motif: "crasse", force: 0.8 }, { at: [1 + e, 1.5 + k, 0.32], u: [0, 0.5, 0], v: [0, 0, 0.23], motif: "crasse", force: 0.8 });
    out.push({ at: [1.5 + k, 6.86, 0.004], u: [0.5, 0, 0], v: [0, -0.14, 0], motif: "crasse", force: 0.9 }, { at: [6.86, 1.5 + k, 0.004], u: [0, -0.5, 0], v: [-0.14, 0, 0], motif: "crasse", force: 0.9 });
  }
  // Le passage : devant la table, le long de l'allée de marbre.
  out.push({ at: [3.3, 3.2, 0.005], u: [1.1, 0.2, 0], v: [-0.2, 0.9, 0], motif: "trace" }, { at: [1.7, 3.6, 0.005], u: [0.6, 0, 0], v: [0, 1.6, 0], motif: "trace", force: 0.7 }, { at: [1.75, 2.9, 0.006], u: [0.5, 0.1, 0], v: [-0.1, 0.5, 0], motif: "rayures", force: 0.6 }, { at: [1.6, 4.9, 0.006], u: [0.1, 0.5, 0], v: [-0.5, 0.1, 0], motif: "rayures", force: 0.5 });
  // Deux ronds de verre sur le bord de cuir et le tapis.
  out.push({ at: [3.62, 4.28, 0.7795], u: [0.042, 0, 0], v: [0, 0.042, 0], motif: "rond" }, { at: [4.95, 4.72, 0.7795], u: [0.03, 0.03, 0], v: [-0.03, 0.03, 0], motif: "rond", force: 0.7 });
  const c = MEUBLES.find((x) => x.id === "coffret");
  if (c) {
    const [f, l]: [V3, V3] = [[Math.cos(c.dir), Math.sin(c.dir), 0], [-Math.sin(c.dir), Math.cos(c.dir), 0]];
    const at = (x: number, y: number, z: number): V3 => [c.x + f[0] * x + l[0] * y, c.y + f[1] * x + l[1] * y, c.z + z];
    const droite = (k: number): V3 => [l[0] * k, l[1] * k, 0];
    out.push({ at: at(0.135 + 0.0106, 0, 0.070), u: droite(0.0236), v: [0, 0, 0.0236], motif: "cadran" }, { at: at(0.135 + 0.0018, 0.118, 0.082), u: droite(0.047), v: [0, 0, 0.0090], motif: "plaque" });
  }
  return out;
}

export function decalques(): THREE.Mesh {
  const [pos, uv, force]: number[][] = [[], [], []];
  for (const q of colles()) {
    const [x, y, w, h] = MOTIFS[q.motif];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) {
      const p = [0, 1, 2].map((i) => q.at[i]! + q.u[i]! * a + q.v[i]! * b);
      pos!.push(p[0]!, p[2]!, -p[1]!);
      uv!.push((x + 1 + ((a + 1) / 2) * (w - 2)) / N, 1 - (y + 1 + ((1 - b) / 2) * (h - 2)) / N);
      force!.push(q.force ?? 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(pos!), 3));
  g.setAttribute("uv", new THREE.BufferAttribute(Float32Array.from(uv!), 2));
  g.setAttribute("force", new THREE.BufferAttribute(Float32Array.from(force!), 1));
  const t = new THREE.CanvasTexture(image());
  t.anisotropy = 8;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    uniforms: { t: { value: t } },
    vertexShader: "attribute float force; varying vec2 vUv; varying float vForce; void main() { vUv = uv; vForce = force; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    // L'image est en sRGB et la multiplication se fait en lumière : on la remet au carré, ou presque.
    fragmentShader: "uniform sampler2D t; varying vec2 vUv; varying float vForce; void main() { vec3 c = texture2D(t, vUv).rgb; gl_FragColor = vec4(mix(vec3(1.0), c * c, vForce), 1.0); }",
  }));
  m.frustumCulled = false;
  m.renderOrder = 1;
  return m;
}
