import { METRO as LIGNES } from "./ambiance.js";
import { PILE, type Collage, type Details, type Dessin, type Mobile, type Pose } from "./details-base.js";

/*
 * La station, habitée. Une zone, un repère qu'on reconnaît à sa silhouette et qu'on peut nommer aux autres :
 *   salle des billets : le soleil (ouest), le tableau des départs (milieu), les poissons (est) ;
 *   quai A : les parapluies (ouest), l'escalier piano (milieu), la montgolfière (est) ;
 *   quai B : la pendule (ouest), l'escalier arc-en-ciel (milieu), le manège d'oiseaux (est) ;
 *   couloir : le linge (ouest), la fuite (milieu), les vélos (est) ;
 *   locaux : 1 le vestiaire, 2 l'atelier, 3 la soufflerie, 4 le poste de contrôle.
 * Tout est à plus de 2,2 m du sol, ou à moins de 30 cm d'un mur : rien ne gêne et rien ne cache.
 */

const E = 0;
const N = Math.PI / 2;
const W = Math.PI;
const S = -Math.PI / 2;
/** Sol des quais. */
const P = 1.1;
/** Faces des murs : [y, direction regardée]. */
const SUD = [0.6, N] as const; // salle des billets, mur du fond
const HALL = [6.0, S] as const; // salle des billets, côté quai
const QUAI_A = [6.3, N] as const;
const QUAI_B = [25.0, S] as const;
const COULOIR_S = [25.3, N] as const;
const COULOIR_N = [28.5, S] as const;
const FOND = [32.4, S] as const; // fond des locaux

// --- Images ---------------------------------------------------------------------------------------------------

type G = CanvasRenderingContext2D;
const TITRE = "'Bricolage Grotesque Variable'";
const fill = (g: G, c: string, x: number, y: number, w: number, h: number): void => void ((g.fillStyle = c), g.fillRect(x, y, w, h));
const disque = (g: G, c: string, x: number, y: number, r: number, a0 = 0, a1 = 7): void => void ((g.fillStyle = c), g.beginPath(), g.moveTo(x, y), g.arc(x, y, r, a0, a1), g.fill());
const forme = (g: G, c: string, ...p: number[]): void => {
  g.fillStyle = c;
  g.beginPath();
  for (let i = 0; i < p.length; i += 2) g.lineTo(p[i]!, p[i + 1]!);
  g.closePath();
  g.fill();
};
const trait = (g: G, c: string, l: number, ...p: number[]): void => {
  g.strokeStyle = c;
  g.lineWidth = l;
  g.lineCap = g.lineJoin = "round";
  g.beginPath();
  for (let i = 0; i < p.length; i += 2) g.lineTo(p[i]!, p[i + 1]!);
  g.stroke();
};
/** Texte centré, serré s'il déborde. */
const mots = (g: G, t: string, x: number, y: number, size: number, c: string, large = 1e3, align: CanvasTextAlign = "center"): void => {
  g.font = `800 ${size}px ${TITRE}`;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillStyle = c;
  g.fillText(t, x, y, large);
};
/** Hasard stable : la même tache au même endroit à chaque partie. */
const sort = (n: number): number => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
/** Affiche de 1,20 × 1,70 m, un peu passée, bords cornés. */
const affiche = (fond: string, dessine: (g: G, w: number, h: number) => void): Dessin => ({
  w: 216, h: 306,
  dessine(g, w, h) {
    fill(g, fond, 0, 0, w, h);
    dessine(g, w, h);
    g.globalAlpha = 0.1;
    for (let i = 0; i < 26; i++) fill(g, i % 2 ? "#fff" : "#201a14", sort(i) * w, sort(i + 40) * h, 2 + sort(i + 9) * 26, 1.4);
    g.globalAlpha = 1;
  },
});
/** Mosaïque : une couleur par tesselle, joints clairs, teinte un peu irrégulière. */
const mosaique = (cols: number, rows: number, t: number, couleur: (x: number, y: number) => [number, number, number]): Dessin => ({
  w: cols * t, h: rows * t,
  dessine(g) {
    fill(g, "#8f8b80", 0, 0, cols * t, rows * t);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const k = 0.86 + 0.24 * sort(i * 7.3 + j * 91.7);
      const [r, v, b] = couleur((i + 0.5) / rows, (j + 0.5) / rows);
      fill(g, `rgb(${r * k},${v * k},${b * k})`, i * t + 0.6, j * t + 0.6, t - 1.2, t - 1.2);
    }
  },
});
const DESTINATIONS = [["A", "Vieux Moulin", "2 min"], ["B", "Université", "4 min"], ["A", "Gare du Port", "9 min"], ["B", "Les Halles", "11 min"], ["A", "Stade", "16 min"]] as const;
const LIGNE = { A: "#2563a8", B: "#d4622a" } as const;

const dessins: Record<string, Dessin> = {
  blanc: { w: 16, h: 16, dessine: (g, w, h) => fill(g, "#fff", 0, 0, w, h) },
  // Le soleil : anneaux chauds, rayons, ciel qui s'assombrit.
  soleil: mosaique(112, 50, 8, (x, y) => {
    const [dx, dy] = [x - 1.12, y - 0.98];
    const d = Math.hypot(dx, dy);
    if (y > 0.9) return y > 0.95 ? [38, 62, 92] : [52, 86, 120];
    if (d < 0.3) return d < 0.13 ? [255, 238, 190] : d < 0.22 ? [250, 200, 92] : [240, 160, 58];
    const ray = Math.floor((Math.atan2(dy, dx) / Math.PI) * 17 + 40) % 2;
    if (d < 0.34) return [206, 84, 46];
    if (d < 0.78) return ray ? [236, 142, 62] : [214, 98, 58];
    if (d < 1.02) return ray ? [196, 84, 74] : [150, 66, 84];
    return ray ? [86, 62, 98] : [58, 56, 92];
  }),
  // Les poissons : trois dos ronds dans des vagues.
  poissons: mosaique(112, 50, 8, (x, y) => {
    for (const [cx, cy, s, c] of [[0.62, 0.40, 1, [240, 146, 58]], [1.42, 0.62, 0.8, [236, 226, 200]], [1.86, 0.26, 0.62, [214, 84, 62]]] as const) {
      const [u, v] = [(x - cx) / s, (y - cy) / s];
      if ((u / 0.30) ** 2 + (v / 0.15) ** 2 < 1) return Math.hypot(u + 0.19, v + 0.03) < 0.028 ? [24, 28, 40] : v > 0.055 ? [246, 236, 212] : Math.hypot(u + 0.02, v + 0.09) < 0.075 || Math.abs(u + 0.115 - v * v * 4) < 0.014 ? [c[0] * 0.72, c[1] * 0.72, c[2] * 0.72] : [c[0], c[1], c[2]];
      if (u > 0.24 && u < 0.46 && Math.abs(v) < (u - 0.22) * 0.75) return [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8];
    }
    const wave = y + 0.05 * Math.sin(x * 7) + 0.03 * Math.sin(x * 15 + 1);
    const k = Math.floor(wave * 9);
    return k % 3 === 0 ? [128, 138, 158] : k % 3 === 1 ? [74, 88, 116] : [44, 54, 82];
  }),
  // Les murs des deux bouts, station refaite. Quai A : une voile, une montagne. Quai B : la lune, un arbre.
  voile: mosaique(46, 26, 8, (x, y) => {
    const [u, v] = [x - 0.9, y - 0.62];
    if (y > 0.74 + 0.03 * Math.sin(x * 11)) return y > 0.88 + 0.02 * Math.sin(x * 13 + 1) ? [38, 46, 68] : [70, 84, 112];
    if (u > 0.02 && u < 0.34 + v * 0.62 && v < 0.02) return [178, 58, 40];
    if (u < -0.02 && u > -0.24 - v * 0.42 && v < 0.02) return [226, 168, 78];
    if (Math.abs(u) < 0.30 - v && v > 0.05 && v < 0.13) return [58, 38, 30];
    return Math.hypot(x - 1.42, y - 0.24) < 0.12 ? [246, 214, 140] : y < 0.4 ? [214, 186, 142] : [230, 208, 168];
  }),
  montagne: mosaique(46, 26, 8, (x, y) => {
    const pic = (cx: number, top: number, k: number): number => y - top - Math.abs(x - cx) * k;
    if (pic(1.25, 0.42, 0.9) > 0) return [52, 40, 46];
    if (pic(0.72, 0.16, 1.05) > 0) return pic(0.72, 0.16, 1.05) < 0.16 + 0.05 * Math.sin(x * 40) ? [240, 230, 208] : [122, 74, 46];
    return Math.hypot(x - 1.38, y - 0.22) < 0.11 ? [200, 66, 42] : y < 0.45 ? [222, 158, 96] : [234, 190, 130];
  }),
  lune: mosaique(46, 26, 8, (x, y) => {
    if (y > 0.74 + 0.09 * Math.abs(((x * 3.4) % 2) - 1)) return Math.floor(x * 14) % 3 === 0 && y > 0.86 && y < 0.93 ? [240, 190, 96] : [58, 42, 52];
    if (Math.hypot(x - 1.0, y - 0.38) < 0.25 && Math.hypot(x - 1.1, y - 0.33) > 0.22) return [244, 226, 176];
    return sort(Math.floor(x * 26) * 3.1 + Math.floor(y * 26) * 17.7) > 0.965 ? [230, 214, 176] : [40, 42, 62];
  }),
  arbre: mosaique(46, 26, 8, (x, y) => {
    if (y > 0.88) return [96, 62, 40];
    for (const [cx, cy, q, c] of [[0.88, 0.32, 0.22, [184, 70, 44]], [0.66, 0.48, 0.16, [218, 142, 62]], [1.1, 0.5, 0.18, [148, 50, 40]], [0.92, 0.55, 0.15, [226, 172, 88]]] as const) if (Math.hypot(x - cx, y - cy) < q) return [c[0], c[1], c[2]];
    return Math.abs(x - 0.88) < 0.035 ? [62, 42, 32] : [232, 216, 180];
  }),
  departs: {
    w: 636, h: 200, vues: 3, cadence: 7,
    dessine(g, w, h, k) {
      fill(g, "#10161b", 0, 0, w, h);
      mots(g, "PROCHAINES RAMES", 16, 20, 19, "#8fa3b2", 400, "left");
      for (let r = 0; r < 4; r++) {
        const [l, to, t] = DESTINATIONS[(r + k) % 5]!;
        const y = 38 + r * 40;
        fill(g, "#1b242b", 10, y, w - 20, 35);
        for (let x = 74; x < w - 150; x += 24) fill(g, "#141b21", x, y, 1.5, 35);
        disque(g, LIGNE[l], 38, y + 17.5, 14);
        mots(g, l, 38, y + 19, 19, "#fff");
        mots(g, to, 76, y + 19, 26, "#f7e3b0", 380, "left");
        mots(g, r === 0 ? "à quai" : t, w - 24, y + 19, 24, r === 0 ? "#8fe39a" : "#f7e3b0", 140, "right");
        fill(g, "rgba(0,0,0,.35)", 10, y + 17, w - 20, 1.5);
      }
    },
  },
  film: affiche("#1d2740", (g, w, h) => {
    forme(g, "#e9c46a", 52, 214, w + 20, 40, w + 20, 170);
    forme(g, "#1d2740", 74, 206, w + 20, 74, w + 20, 96);
    fill(g, "#0f1524", 24, 196, 60, 40), disque(g, "#0f1524", 40, 184, 20), disque(g, "#0f1524", 72, 180, 15), disque(g, "#e9dcc2", 40, 184, 7), disque(g, "#e9dcc2", 72, 180, 5);
    mots(g, "NUIT DU FILM", w / 2, 38, 30, "#f4ead2", w - 24), mots(g, "de 20 h à l'aube", w / 2, h - 34, 20, "#e9c46a", w - 24);
  }),
  cirque: affiche("#f0e2c4", (g, w) => {
    for (let i = 0; i < 8; i++) forme(g, i % 2 ? "#f0e2c4" : "#c2402f", w / 2, 74, 14 + i * 24, 176, 14 + (i + 1) * 24, 176);
    for (let i = 0; i < 6; i++) fill(g, i % 2 ? "#e8d3a8" : "#a93526", 30 + i * 26, 176, 26, 60);
    forme(g, "#2b3a52", w / 2 - 20, 236, w / 2, 186, w / 2 + 20, 236), forme(g, "#d9a441", w / 2, 50, w / 2 + 26, 60, w / 2, 72);
    mots(g, "CIRQUE", w / 2, 270, 44, "#2b3a52", w - 30), mots(g, "place du Marché", w / 2, 28, 19, "#2b3a52", w - 40);
  }),
  cafe: affiche("#d98a3d", (g, w, h) => {
    disque(g, "#f3d9a4", w / 2, 150, 82), forme(g, "#fbf4e4", 62, 130, 154, 130, 140, 190, 76, 190), fill(g, "#5a3322", 66, 130, 84, 8);
    trait(g, "#fbf4e4", 9, 152, 144, 172, 150, 166, 172, 146, 172);
    for (const x of [88, 108, 128]) trait(g, "#fbf4e4", 5, x, 118, x + 7, 104, x - 3, 92, x + 4, 78);
    fill(g, "#fbf4e4", 54, 194, 108, 7), mots(g, "CAFÉ MOULU", w / 2, 34, 32, "#40231a", w - 24), mots(g, "au kiosque, quai A", w / 2, h - 30, 19, "#40231a", w - 30);
  }),
  horloges: affiche("#2f5d57", (g, w, h) => {
    for (const [x, y, r, a] of [[78, 118, 52, 1], [152, 176, 40, 3.4], [66, 206, 30, 5]] as const) {
      disque(g, "#d9b36a", x, y, r), disque(g, "#f6efdc", x, y, r * 0.84);
      trait(g, "#24302c", 4, x, y, x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55), trait(g, "#24302c", 3, x, y, x + Math.cos(a + 2) * r * 0.72, y + Math.sin(a + 2) * r * 0.72);
    }
    mots(g, "MUSÉE", w / 2, 36, 38, "#f6efdc", w - 30), mots(g, "des horloges", w / 2, h - 34, 27, "#d9b36a", w - 30);
  }),
  opera: affiche("#5b1f2c", (g, w, h) => {
    g.fillStyle = "#efe0c2", g.beginPath(), g.ellipse(86, 140, 44, 58, -0.15, 0, 7), g.fill();
    g.fillStyle = "#d9a441", g.beginPath(), g.ellipse(138, 170, 40, 52, 0.2, 0, 7), g.fill();
    for (const [x, y, s] of [[70, 128, 1], [100, 124, 1], [126, 160, -1], [152, 166, -1]] as const) trait(g, "#3a121b", 6, x - 8, y + 4 * s, x, y - 3 * s, x + 8, y + 4 * s);
    trait(g, "#3a121b", 6, 68, 162, 86, 174, 104, 160), trait(g, "#3a121b", 6, 122, 204, 138, 192, 154, 206);
    mots(g, "OPÉRA", w / 2, 40, 46, "#efe0c2", w - 26), mots(g, "saison d'hiver", w / 2, h - 32, 23, "#d9a441", w - 30);
  }),
  jardin: affiche("#e6ead8", (g, w, h) => {
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + (i - 4) * 0.34;
      const [x, y] = [w / 2 + Math.cos(a) * 92, 216 + Math.sin(a) * 118];
      const [nx, ny] = [-Math.sin(a) * 17, Math.cos(a) * 17];
      g.fillStyle = i % 2 ? "#3f7d5a" : "#6aa06b", g.beginPath(), g.moveTo(w / 2, 216), g.quadraticCurveTo((w / 2 + x) / 2 + nx, (216 + y) / 2 + ny, x, y), g.quadraticCurveTo((w / 2 + x) / 2 - nx, (216 + y) / 2 - ny, w / 2, 216), g.fill();
    }
    forme(g, "#b5643f", w / 2 - 34, 214, w / 2 + 34, 214, w / 2 + 24, 254, w / 2 - 24, 254);
    mots(g, "JARDIN D'HIVER", w / 2, 36, 27, "#28503c", w - 24), mots(g, "entrée libre", w / 2, h - 26, 20, "#28503c", w - 30);
  }),
  trouves: affiche("#3b6d92", (g, w, h) => {
    disque(g, "#f2c14e", w / 2, 148, 66, Math.PI, 0);
    for (let i = 0; i < 4; i++) disque(g, "#3b6d92", w / 2 - 49.5 + i * 33, 150, 16.5);
    trait(g, "#f7f1e2", 6, w / 2, 146, w / 2, 214, w / 2 + 7, 224, w / 2 + 19, 222, w / 2 + 22, 210);
    mots(g, "OBJETS TROUVÉS", w / 2, 38, 27, "#f7f1e2", w - 22), mots(g, "guichet 2", w / 2, h - 32, 24, "#f2c14e", w - 30);
  }),
  droite: affiche("#f4c534", (g, w, h) => {
    for (let i = 0; i < 6; i++) fill(g, "#22282e", 26 + i * 27, 214 - i * 20, 164 - i * 27, 20);
    trait(g, "#c2402f", 15, 60, 132, 128, 84), forme(g, "#c2402f", 116, 62, 152, 66, 134, 98);
    mots(g, "TENEZ", w / 2, 34, 38, "#22282e", w - 30), mots(g, "la droite", w / 2, h - 34, 32, "#22282e", w - 30);
  }),
  quaiA: { w: 460, h: 92, dessine: (g, w, h) => (fill(g, "#1d4e86", 0, 0, w, h), mots(g, "QUAI A", w / 2, h / 2 + 4, 62, "#fff", w - 30)) },
  quaiB: { w: 460, h: 92, dessine: (g, w, h) => (fill(g, "#1d4e86", 0, 0, w, h), mots(g, "QUAI B", w / 2, h / 2 + 4, 62, "#fff", w - 30)) },
  // Ligne et ses arrêts, au-dessus des quais.
  arrets: {
    w: 620, h: 74,
    dessine(g, w, h) {
      fill(g, "#eef1f1", 0, 0, w, h), trait(g, "#c9ced0", 3, 2, 2, w - 2, 2, w - 2, h - 2, 2, h - 2, 2, 2), trait(g, "#fff", 13, 40, 50, w - 40, 50);
      trait(g, "#7a848b", 8, 40, 50, w - 40, 50);
      ["Stade", "Vieux Moulin", "Terminus", "Les Halles", "Université", "Gare du Port"].forEach((t, i) => {
        const x = 40 + (i * (w - 80)) / 5;
        disque(g, i === 2 ? "#c2402f" : "#fff", x, 50, 11), trait(g, "#22282e", 3, ...Array.from({ length: 13 }, (_, k) => [x + Math.cos(k / 1.9099) * 11, 50 + Math.sin(k / 1.9099) * 11]).flat());
        mots(g, t, Math.max(44, Math.min(w - 52, x)), 22, i === 2 ? 20 : 17, i === 2 ? "#c2402f" : "#22282e", 100);
      });
    },
  },
  ...Object.fromEntries([1, 2, 3, 4].map((n) => [`n${n}`, { w: 108, h: 132, dessine: (g: G, w: number, h: number) => mots(g, String(n), w / 2, h / 2 + 8, 142, "#fff") } satisfies Dessin])),
  // Marches du piano : dessus ivoire, noires à cheval sur deux marches, donc surtout visibles sur les contremarches.
  ...Object.fromEntries((["", "h", "b", "hb"] as const).map((k) => [`touche_${k}`, {
    w: 160, h: 30,
    dessine(g: G, w: number, h: number) {
      fill(g, "#efeadc", 0, 0, w, h), fill(g, "#a9a392", 0, 0, w, 1.5);
      if (k.includes("h")) fill(g, "#17191d", 58, 0, w - 58, 11);
      if (k.includes("b")) fill(g, "#17191d", 58, h - 11, w - 58, 11);
    },
  } satisfies Dessin])),
  noire: { w: 160, h: 16, dessine: (g, w, h) => (fill(g, "#efeadc", 0, 0, w, h), fill(g, "#17191d", 58, 0, w - 58, h), fill(g, "#4a4f58", 62, 1, w - 66, 2)) },
  portee: {
    w: 340, h: 150,
    dessine(g, w) {
      for (let i = 0; i < 5; i++) trait(g, "#e9e2cf", 3, 6, 40 + i * 18, w - 6, 40 + i * 18);
      for (const [x, y, deux] of [[60, 94, 0], [112, 76, 1], [186, 58, 0], [236, 85, 1]] as const) for (const d of deux ? [0, 38] : [0]) {
        g.fillStyle = "#f2b84b", g.beginPath(), g.ellipse(x + d, y, 12, 9, -0.35, 0, 7), g.fill(), trait(g, "#f2b84b", 4.5, x + d + 10, y - 2, x + d + 10, y - 50);
        if (deux && d) trait(g, "#f2b84b", 9, x + 10, y - 50, x + d + 10, y - 50);
      }
    },
  },
  arc: { w: 340, h: 170, dessine: (g, w, h) => ["#d8483a", "#e98a36", "#f0c544", "#5fa765", "#3f86b8", "#6a5a9e"].forEach((c, i) => ((g.strokeStyle = c), (g.lineWidth = 19), g.beginPath(), g.arc(w / 2, h, 156 - i * 19, Math.PI, 0), g.stroke())) },
  ecran_plan: {
    w: 200, h: 96, vues: 3, cadence: 1.6,
    dessine(g, w, h, k) {
      fill(g, "#0c1a22", 0, 0, w, h), trait(g, "#2f7fc0", 5, 10, 34, w - 10, 34), trait(g, "#d4733a", 5, 10, 64, w - 10, 64), trait(g, "#8fa3b2", 3, 92, 34, 108, 64);
      for (let i = 0; i < 6; i++) disque(g, "#dfe9ee", 18 + i * 33, 34, 3.4), disque(g, "#dfe9ee", 18 + i * 33, 64, 3.4);
      fill(g, "#8fe39a", 30 + k * 46, 29, 18, 10), fill(g, "#8fe39a", 150 - k * 40, 59, 18, 10);
    },
  },
  ecran_quai: {
    w: 200, h: 96, vues: 3, cadence: 2.3,
    dessine(g, w, h, k) {
      const v = [["#27323a", "#3c4a54"], ["#1f2a31", "#46545d"], ["#2b363d", "#36434c"]][k]!;
      fill(g, v[0]!, 0, 0, w, h), forme(g, v[1]!, 0, h, w * 0.42, 34, w * 0.58, 34, w, h), forme(g, "#c99d2e", w * 0.5, 34, w * 0.52, 34, w * 0.82, h, w * 0.76, h);
      for (let i = 0; i < 4; i++) fill(g, "#aebcc6", 24 + i * 44, 8 + (k === 1 && i === 2 ? 60 : 0), 22, 3);
      g.globalAlpha = 0.18;
      for (let y = 0; y < h; y += 4) fill(g, "#000", 0, y, w, 2);
      g.globalAlpha = 1;
      disque(g, "#e0483e", 12, 12, 4), mots(g, `CAM ${k + 2}`, w - 8, h - 11, 13, "#dfe9ee", 90, "right");
    },
  },
  avis: {
    w: 104, h: 146,
    dessine(g, w, h) {
      fill(g, "#f3efe2", 0, 0, w, h), fill(g, "#c2402f", 0, 0, w, 22), mots(g, "AVIS", w / 2, 12, 16, "#fff");
      for (let i = 0; i < 9; i++) fill(g, "#8c8a80", 12, 36 + i * 10, 80 - sort(i + 3) * 34, 3);
      fill(g, "#59707f", 60, 128, 32, 8);
    },
  },
  horaires: {
    w: 146, h: 196,
    dessine(g, w, h) {
      fill(g, "#eef1f1", 0, 0, w, h), fill(g, "#1d4e86", 0, 0, w, 28), mots(g, "HORAIRES", w / 2, 15, 18, "#fff", w - 14);
      for (let r = 0; r < 14; r++) for (let c = 0; c < 5; c++) fill(g, c ? "#6a747b" : "#1d4e86", 10 + c * 27, 38 + r * 11, c ? 17 : 13, 4);
    },
  },
  danger: { w: 110, h: 100, dessine: (g, w, h) => (forme(g, "#22282e", w / 2, 0, w, h, 0, h), forme(g, "#f4c534", w / 2, 13, w - 11, h - 6, 11, h - 6), forme(g, "#22282e", 60, 28, 42, 62, 54, 62, 48, 88, 70, 52, 57, 52)) },
  interdit: { w: 100, h: 100, dessine: (g) => (disque(g, "#c2402f", 50, 50, 49), disque(g, "#f6f3ea", 50, 50, 39), fill(g, "#22282e", 44, 24, 13, 34), disque(g, "#22282e", 50, 20, 7), trait(g, "#c2402f", 10, 22, 22, 78, 78)) },
  fleche: { w: 150, h: 76, dessine: (g) => forme(g, "#fff", 0, 26, 92, 26, 92, 0, 150, 38, 92, 76, 92, 50, 0, 50) },
  rayures: { w: 220, h: 26, dessine: (g, w, h) => { fill(g, "#e0ae2b", 0, 0, w, h); for (let x = -20; x < w; x += 36) forme(g, "#22282e", x, h, x + 18, h, x + 36, 0, x + 18, 0); } },
  regard: {
    w: 96, h: 96,
    dessine(g) {
      disque(g, "#3a4248", 48, 48, 47), disque(g, "#59646b", 48, 48, 42);
      for (let i = 0; i < 7; i++) fill(g, "#2a3136", 16, 17 + i * 9.6, 64, 4);
    },
  },
  tache: { w: 150, h: 120, dessine: (g) => { for (let i = 0; i < 22; i++) (g.globalAlpha = 0.045), disque(g, "#20262b", 75 + (sort(i) - 0.5) * 86, 60 + (sort(i + 50) - 0.5) * 62, 10 + sort(i + 20) * 26); g.globalAlpha = 1; } },
  coulure: { w: 70, h: 240, dessine: (g, _w, h) => { for (let i = 0; i < 9; i++) { const [x, l] = [8 + sort(i + 5) * 54, h * (0.35 + 0.62 * sort(i + 71))]; const d = g.createLinearGradient(0, 0, 0, l); d.addColorStop(0, "rgba(112,66,36,.42)"), d.addColorStop(1, "rgba(112,66,36,0)"), (g.fillStyle = d), g.fillRect(x, 0, 2 + sort(i) * 6, l); } } },
  fissure: { w: 200, h: 150, dessine: (g) => { let [x, y] = [6, 20]; for (let i = 0; i < 15; i++) { const [nx, ny] = [x + 8 + sort(i) * 11, y + (sort(i + 31) - 0.32) * 24]; trait(g, "rgba(34,38,42,.72)", 3.4 - i * 0.18, x, y, nx, ny); if (i % 4 === 2) trait(g, "rgba(34,38,42,.5)", 1.5, nx, ny, nx + 9, ny + 26, nx + 4, ny + 44); [x, y] = [nx, ny]; } } },
  flaque: { w: 190, h: 130, dessine: (g) => { g.fillStyle = "rgba(96,122,138,.5)", g.beginPath(); for (let i = 0; i <= 18; i++) { const a = (i / 18) * Math.PI * 2; const r = 1 + 0.17 * Math.sin(a * 3 + 1) + 0.08 * Math.sin(a * 5); g.lineTo(95 + Math.cos(a) * 72 * r, 65 + Math.sin(a) * 46 * r); } g.fill(), trait(g, "rgba(224,238,246,.55)", 4, 52, 46, 78, 36, 108, 35); } },
  journal: { w: 96, h: 120, dessine: (g, w, h) => { fill(g, "#ddd8ca", 0, 0, w, h), fill(g, "#4a4c4c", 8, 8, 80, 12), fill(g, "#9aa0a0", 8, 28, 38, 32); for (let i = 0; i < 14; i++) fill(g, "#8d8f8a", i < 6 ? 52 : 8 + (i % 2) * 42, i < 6 ? 28 + i * 6 : 68 + Math.floor((i - 6) / 2) * 10, 36, 2.4); fill(g, "rgba(0,0,0,.14)", 47, 0, 2, h); } },
  ticket: { w: 60, h: 30, dessine: (g, w, h) => (fill(g, "#e8d9a8", 0, 0, w, h), fill(g, "#7a4a2c", 0, 11, w, 6), fill(g, "#8d8468", 8, 22, 30, 3)) },
  pas: { w: 60, h: 150, dessine: (g) => { for (const [x, y] of [[16, 118], [42, 78], [16, 36]] as const) (g.fillStyle = "rgba(60,54,48,.34)"), g.beginPath(), g.ellipse(x, y, 9, 15, 0, 0, 7), g.fill(), g.beginPath(), g.ellipse(x, y + 21, 7, 7, 0, 0, 7), g.fill(); } },
  tag1: { w: 300, h: 100, dessine: (g) => (trait(g, "#e9e2d0", 17, 24, 74, 44, 26, 66, 74), trait(g, "#e9e2d0", 17, 92, 26, 92, 72, 124, 72), trait(g, "#e9e2d0", 17, 150, 28, 184, 28, 150, 72, 184, 72), trait(g, "#e9e2d0", 17, 212, 28, 212, 72, 246, 50, 212, 30), trait(g, "#c2402f", 5, 14, 90, 276, 86)) },
  tag2: { w: 180, h: 110, dessine: (g) => (disque(g, "#8fd0b8", 90, 56, 40), disque(g, "#22282e", 76, 48, 6), disque(g, "#22282e", 104, 48, 6), trait(g, "#22282e", 6, 70, 68, 90, 78, 110, 68), trait(g, "#8fd0b8", 9, 90, 16, 90, 4), trait(g, "#8fd0b8", 9, 50, 58, 24, 40), trait(g, "#8fd0b8", 9, 130, 58, 158, 76)) },
  tableau_craie: {
    w: 190, h: 126,
    dessine(g, w, h) {
      fill(g, "#7a5230", 0, 0, w, h), fill(g, "#2b4038", 6, 6, w - 12, h - 12), mots(g, "SEMAINE", 62, 24, 17, "#dfe6da", 90);
      for (let r = 0; r < 5; r++) trait(g, "rgba(223,230,218,.65)", 2, 18, 42 + r * 15, 18 + 30 + sort(r) * 46, 42 + r * 15), trait(g, r % 2 ? "#e9c46a" : "#9fd0c0", 2.6, 116 + (r % 3) * 20, 38 + r * 15, 122 + (r % 3) * 20, 45 + r * 15, 132 + (r % 3) * 20, 34 + r * 15);
    },
  },
};

// --- Places ----------------------------------------------------------------------------------------------------

const mur = ([y, dir]: readonly [number, number], z: number, ...xs: number[]): Pose[] => xs.map((x) => [x, y, z, dir]);
const collages: Collage[] = [];
/** Ce que la station refaite remplace : affiches et cadres de couleur, escaliers peints, lignes au sol. */
const anciens = new Set<Collage>();
const ancien = (pose: () => void): void => {
  const n = collages.length;
  pose();
  for (const c of collages.slice(n)) anciens.add(c);
};
const colle = (image: string, x: number, y: number, z: number, dir: number, l: number, o: Partial<Collage> = {}): void => void collages.push({ image, x, y, z, dir, l, ...o });
const sol = (image: string, x: number, y: number, l: number, dir = N, o: Partial<Collage> = {}): void => colle(image, x, y, P, dir, l, { plat: true, ...o });
const cadres: Pose[] = [];
/** Une affiche dans son cadre, le bas à 65 cm du sol. */
const placarde = ([y, dir]: readonly [number, number], ...list: [number, string][]): void => {
  for (const [x, image] of list) {
    cadres.push([x, y, P + 1.6, dir]);
    colle(image, x, y + Math.sin(dir) * 0.024, P + 1.6, dir, 1.2);
  }
};

ancien(() => {
placarde(SUD, [13.8, "film"], [16.5, "cafe"], [38.6, "horloges"]);
placarde(HALL, [4.2, "trouves"], [18.7, "opera"], [22.6, "droite"], [30.2, "jardin"], [38.6, "film"], [50.6, "cafe"]);
placarde(QUAI_A, [15.4, "cirque"], [18.8, "horloges"], [22.0, "jardin"], [24.6, "opera"], [31.2, "trouves"], [34.0, "cafe"], [38.4, "droite"], [48.0, "film"]);
placarde(QUAI_B, [2.4, "opera"], [13.7, "droite"], [17.2, "film"], [26.2, "horloges"], [36.6, "trouves"], [41.0, "cirque"], [43.6, "cafe"], [51.2, "horloges"], [52.9, "jardin"]);
});

// Salle des billets : deux mosaïques face à face avec les portiques, le tableau entre les deux.
colle("soleil", 6.2, SUD[0], 4.55, N, 9);
colle("poissons", 44.6, SUD[0], 4.55, N, 9);
colle("departs", 27.6, SUD[0] + 0.246, 5.2, N, 4.2, { lueur: 0.85 });
for (const [x, m] of [[7.6, HALL], [39.8, HALL], [29.95, QUAI_A], [12.6, QUAI_B], [34.4, QUAI_B]] as const) colle("horaires", x, m[0], P + 1.7, m[1], 0.74);
for (const [x, z] of [[24.3, 1], [31.6, 1]] as const) colle("avis", x, SUD[0], P + 1.75 * z, N, 0.36);

// Quais : lignes, noms, arrêts.
for (const [x, y, dir, image] of [[19.4, ...QUAI_A, "quaiA"], [39.4, ...QUAI_A, "quaiA"], [51.6, ...QUAI_A, "quaiA"], [28.4, ...QUAI_B, "quaiB"], [53.0, ...QUAI_B, "quaiB"]] as const) colle(image, x, y + Math.sin(dir) * 0.036, 3.75, dir, 2.28);
for (const [x, y, dir] of [[23.3, ...QUAI_A], [32.6, ...QUAI_A], [18.0, ...QUAI_B], [44.6, ...QUAI_B]] as const) colle("arrets", x, y, 3.95, dir, 3.4);

// L'escalier piano (sud) : une octave et demie de marches, une portée sur chaque flanc.
const MARCHES = 20;
const PAS = 7.4 / MARCHES;
/** Noire entre cette touche et la suivante, de do à si. */
const DIESE = [true, true, false, true, true, true, false];
const marche = (k: number): number => P + ((k + 0.75) / MARCHES) * 4;
ancien(() => {
for (let k = 0; k < MARCHES; k++) {
  const [avant, apres] = [k > 0 && DIESE[(k + 6) % 7]!, DIESE[k % 7]!];
  colle(`touche_${apres ? "h" : ""}${avant ? "b" : ""}`, 18.6 + (k + 0.5) * PAS, 10.6, marche(k), E, 2, { plat: true, h: PAS });
  const bas = k ? marche(k - 1) : P;
  const h = marche(k) - bas;
  avant ? colle("noire", 18.6 + k * PAS, 10.6, bas + h / 2, W, 2, { h }) : colle("blanc", 18.6 + k * PAS, 10.6, bas + h / 2, W, 2, { h, teinte: 0xe6e0d0 });
}
for (const [y, dir] of [[9.6, S], [11.6, N]] as const) colle("portee", 24.0, y, 2.35, dir, 3.4);
// L'escalier arc-en-ciel (nord) : chaque contremarche a sa couleur.
const ARC = [0xd8483a, 0xe07038, 0xe98a36, 0xf0a93c, 0xf0c544, 0xc8bf52, 0x93b35a, 0x5fa765, 0x4a9a88, 0x3f8fa8, 0x3f86b8, 0x4a72b0, 0x5a64a6, 0x6a5a9e];
for (let k = 0; k < MARCHES; k++) {
  const bas = k ? marche(k - 1) : P;
  const h = marche(k) - bas;
  colle("blanc", 37.4 - k * PAS, 20.4, bas + h / 2, E, 2, { h, teinte: ARC[Math.min(13, Math.floor(k * 0.7))]! });
}
for (const [y, dir] of [[19.4, S], [21.4, N]] as const) colle("arc", 32.2, y, 2.25, dir, 3.4);

// Un bandeau de couleur par pilier : la couleur dit le bout de la station, le quai se lit au nombre de traits.
for (const [xs, y, traits] of [[[6, 14.6, 41.4, 50], 9.75, 1], [[8, 15, 41, 49], 20.95, 2]] as const) for (const x of xs) for (let t = 0; t < traits; t++) for (const [dx, dy, dir] of [[0.35, 0, E], [-0.35, 0, W], [0, 0.35, N], [0, -0.35, S]] as const)
  colle("blanc", x + dx, y + dy, 3.95 + t * 0.34, dir, 0.7, { h: 0.24, teinte: x < 28 ? 0xe98a36 : 0x3f8fa8 });
// Lignes de guidage au sol, des portiques aux escaliers et aux quais.
const ligne = (x0: number, y0: number, x1: number, y1: number, c: number): void => {
  const l = Math.hypot(x1 - x0, y1 - y0);
  sol("blanc", (x0 + x1) / 2, (y0 + y1) / 2, 0.11, Math.atan2(y1 - y0, x1 - x0), { h: l + 0.11, teinte: c });
};
for (const [c, d] of [[LIGNES.a, 0], [LIGNES.b, 0.24]] as const) {
  ligne(11.5, 7.1, 11.5, 8.7 + d, c), ligne(11.5, 8.7 + d, 17.4, 8.7 + d, c), ligne(17.4, 8.7 + d, 17.4, 10.4 + d, c);
  ligne(43.5, 7.1, 43.5, 8.7 + d, c), ligne(43.5, 8.7 + d, 32.4, 8.7 + d, c);
}
ligne(38.4, 20.4, 39.6, 20.4, LIGNES.b), ligne(39.6, 20.4, 39.6, 24.0, LIGNES.b), ligne(39.6, 24.0, 47.6, 24.0, LIGNES.b), ligne(22.5, 24.9, 22.5, 22.6, LIGNES.b), ligne(22.5, 22.6, 38.4, 22.6, LIGNES.b);
});

// Les murs des deux bouts.
ancien(() => {
for (const [x, dir, y, image] of [[0.6, E, 12.3, "jardin"], [0.6, E, 21.3, "cirque"], [0.6, E, 3.0, "horloges"], [55.4, W, 12.0, "opera"], [55.4, W, 19.2, "cafe"], [55.4, W, 3.0, "trouves"]] as const) {
  cadres.push([x, y, P + 1.6, dir]);
  colle(image, x + Math.cos(dir) * 0.024, y, P + 1.6, dir, 1.2);
}
});
colle("quaiB", 0.636, 23.4, 3.75, E, 2.28), colle("quaiB", 55.364, 23.2, 3.75, W, 2.28);
colle("n1", 0.6, 26.9, P + 1.7, E, 1.3, { teinte: 0xe9b33a }), colle("n4", 55.4, 26.9, P + 1.7, W, 1.3, { teinte: 0x9fd08a });
colle("tableau_craie", 55.4, 31.7, P + 1.7, W, 1.3), colle("horaires", 0.6, 31.6, P + 1.7, E, 0.74), colle("fissure", 0.6, 20.8, 3.4, E, 1.2, { tourne: 0.3 }), colle("coulure", 55.4, 20.4, 3.6, W, 0.62);

// Couloir : un grand numéro devant et à côté de chaque local, une flèche vers le suivant.
for (const [n, x, c] of [[1, 7.6, 0xe9b33a], [2, 19.8, 0x7fc1d8], [3, 35.2, 0xe98a7a], [4, 50.8, 0x9fd08a]] as const) {
  sol(`n${n}`, x, 26.9, 1.5, N, { teinte: c });
  colle(`n${n}`, x - (n === 3 ? 2.35 : 1.55), COULOIR_N[0], P + 1.55, S, 0.95, { teinte: c });
  colle(`n${n}`, x + 1.55, COULOIR_N[0], P + 1.55, S, 0.95, { teinte: c });
  // Le même numéro au fond du local, vu depuis sa porte.
  colle(`n${n}`, x + (n === 3 ? -5.3 : n === 2 ? -4.6 : n === 4 ? 3.6 : -5.2), FOND[0], P + 1.7, S, 1.3, { teinte: c });
}
for (const [x, dir] of [[14, E], [27.5, W], [30, E], [43.5, W]] as const) sol("fleche", x, 26.0, 1.1, dir + N, { teinte: LIGNES.service });
for (const [x, m] of [[17.4, COULOIR_N], [31.8, COULOIR_N], [35.4, QUAI_B]] as const) colle("danger", x, m[0], P + 1.75, m[1], 0.36);
colle("interdit", 24.6, QUAI_B[0], P + 1.8, S, 0.42), colle("interdit", 7.0, QUAI_B[0], P + 1.8, S, 0.42), colle("interdit", 46.1, QUAI_B[0], P + 1.8, S, 0.42);
colle("tableau_craie", 3.2, FOND[0], P + 1.7, S, 1.2), colle("avis", 13.85, 31.9, P + 1.6, W, 0.36), colle("avis", 26.4, FOND[0], P + 1.6, S, 0.36), colle("horaires", 53.4, FOND[0], P + 1.6, S, 0.7);

// Poste de contrôle : six écrans, dont trois caméras de quai.
for (let i = 0; i < 6; i++) colle(i % 2 ? "ecran_quai" : "ecran_plan", 47 + ((i % 3) - 1) * 1.21, FOND[0] - 0.157, 2.78 + 0.325 - Math.floor(i / 3) * 0.65, S, 1.06, { lueur: 0.9 });

// Ce que le temps et les gens laissent : taches, coulures sous les joints, fissures, journaux, tickets, traces.
for (const [x, y, l, r] of [[6, 3.4, 1.4, 0], [24.6, 3.2, 1.8, 1], [44, 4.4, 1.5, 2], [12, 8.2, 1.6, 3], [33, 12.2, 1.9, 1], [50.4, 12, 1.4, 5], [6.4, 22.4, 1.7, 2], [27, 24, 1.8, 0], [43, 18.6, 1.5, 4], [4, 27, 1.6, 1], [31, 27.6, 1.9, 2], [46, 27, 1.5, 3], [18, 30, 2, 2], [38, 30.4, 1.6, 1], [11, 30, 1.4, 5]] as const) sol("tache", x, y, l, r);
for (const [x, m, z] of [[12.4, SUD, 7.0], [21.0, SUD, 6.6], [35.6, SUD, 7.2], [43.4, SUD, 6.8], [20.7, QUAI_A, 3.5], [53.6, QUAI_A, 3.5], [20.9, QUAI_B, 3.5], [38.0, QUAI_B, 3.0], [9.4, COULOIR_S, 3.4], [29.8, COULOIR_S, 3.4], [50.6, COULOIR_S, 3.4], [12.2, FOND, 3.4], [28.7, FOND, 3.4]] as const) colle("coulure", x, m[0], z, m[1], 0.62);
for (const [x, m, z, t] of [[18.6, SUD, 5.4, 0.3], [52.8, SUD, 2.2, -0.4], [3.4, QUAI_A, 3.2, 0.2], [27.0, COULOIR_N, 2.6, -0.2], [17.2, COULOIR_S, 2.8, 0.5], [44.2, FOND, 3.7, 0.1], [40.2, QUAI_B, 2.6, 0.4]] as const) colle("fissure", x, m[0], z, m[1], 1.3, { tourne: t });
for (const [x, y, r] of [[22.4, 4.6, 0.6], [39.2, 2.4, 2.2], [15.8, 13.0, 1.1], [46.6, 11.4, 2.7], [10.4, 23.4, 0.3], [36.8, 18.2, 1.9], [54, 28, 0.8], [23.6, 31.6, 2.4]] as const) sol("journal", x, y, 0.38, r);
for (const [x, y, r] of [[11.8, 5.0, 0.4], [12.6, 7.3, 2.1], [10.3, 7.6, 1.2], [43.0, 5.1, 2.9], [44.4, 7.2, 0.9], [27.4, 4.2, 1.7], [25.6, 2.6, 0.2], [30.9, 3.0, 2.5], [19.4, 4.6, 1.0], [35.0, 4.7, 0.5]] as const) sol("ticket", x, y, 0.11, r);
for (const [x, y, dir] of [[8.2, 25.9, E], [22.5, 24.2, S], [35.2, 28.0, N], [5.4, 24.0, S]] as const) sol("pas", x, y, 0.55, dir);
sol("flaque", 27.2, 27.5, 1.7), sol("flaque", 1.9, 13.0, 1.2, E), sol("flaque", 39.6, 30.4, 1.3, E);
// Plus de plaque d'égout peinte : il y a de vraies trappes de visite, une fausse se prendrait pour l'une d'elles.
// Dans la fosse : ce que seuls les rats et les tagueurs voient.
colle("tag1", 16, 17, 0.55, S, 2.6), colle("tag2", 38.4, 17, 0.55, S, 1.5), colle("tag2", 9.2, 14, 0.55, N, 1.4), colle("tag1", 45.2, 14, 0.55, N, 2.4, { teinte: 0xbfe0ea });
for (let x = 6; x < 54; x += 8) if (x !== 22) colle("rayures", x, 17, 0.97, S, 1.1); // là, c'est la bouche de la galerie nord

// L'heure de la station est la vraie.
const now = new Date();
const minutes = now.getMinutes() + now.getSeconds() / 60;
const TOUR = Math.PI * 2;
const pendule = (x: number, y: number, z: number, dir: number, k: number): Mobile[] => [
  { piece: "aiguille_h", at: [x, y, z, dir, k, PILE], angle: -((now.getHours() % 12) + minutes / 60) / 12 * TOUR, tourne: -TOUR / 43200 },
  { piece: "aiguille_m", at: [x, y, z, dir, k, PILE], angle: (-minutes / 60) * TOUR, tourne: -TOUR / 3600 },
];
const PENDULES: Pose[] = [[9.2, QUAI_B[0], 3.5, S, 1, PILE], [2.6, SUD[0], 5.6, N, 0.42, PILE], [36.6, FOND[0], 3.75, S, 0.3, PILE]];

/** Un pigeon au sol, qui rejoint son perchoir quand on approche : corps et deux ailes. */
const pigeon = (x: number, y: number, dir: number, haut: [number, number, number], phase: number): Mobile[] => {
  const envol = [haut[0] - x, haut[1] - y, haut[2] - P, 6.2] as const;
  const at: Pose = [x, y, P, dir];
  return [
    { piece: "pigeon", at, axe: [1, 0, 0], envol },
    { piece: "aile_g", at, axe: [0, 0, 1], pivot: [0.055, 0.128, 0.02], balance: [1.25, 30], phase, envol },
    { piece: "aile_d", at, axe: [0, 0, 1], pivot: [-0.055, 0.128, 0.02], balance: [-1.25, 30], phase, envol },
  ];
};

const PARAPLUIES: [string, number, number, number][] = [
  ["a", 4.2, 8.2, 6.15], ["b", 5.6, 9.6, 6.35], ["c", 4.6, 11.2, 6.55], ["b", 7.4, 8.4, 5.95], ["a", 7.8, 10.8, 6.65], ["c", 9.0, 9.5, 6.25], ["a", 6.4, 12.4, 6.75], ["c", 2.8, 9.8, 6.45],
  ["b", 9.2, 12.3, 6.55], ["a", 13.0, 8.6, 6.15], ["b", 12.9, 12.0, 6.65], ["c", 3.0, 12.6, 6.75],
];

export const METRO: Details = {
  coupe: [4, 2],
  grandes: new Set(["departs", "pendule", "plaque_quai", "soufflerie", "pupitre", "guichet", "cadre", "outils", "velo", "pateres"]),
  pieces: {
    departs: [[27.6, SUD[0], 5.2, N]],
    guichet: mur(SUD, P, 23.2, 25.3, 30.4, 32.4),
    pendule: PENDULES,
    cadre: cadres,
    plaque_quai: [...mur(QUAI_A, 3.75, 19.4, 39.4, 51.6), ...mur(QUAI_B, 3.75, 28.4, 53.0), [0.6, 23.4, 3.75, E], [55.4, 23.2, 3.75, W]],
    pause: [[10.9, 31.55, P + 1.2, S]],
    chantier: [[23.6, 30.0, P + 1.7, S], [32.8, 31.7, P + 1.7, S]],
    presse: [[19.7, 3.74, P + 1.01, N, 0.95]],
    cafe: [[35.3, 3.72, P + 1.01, N, 0.95]],
    camera: [[0.6, 5.2, 4.3, E], [55.4, 5.2, 4.3, W], ...mur(QUAI_A, 4.3, 26.6, 29.2), ...mur(QUAI_B, 4.3, 24.0, 45.9), ...mur(COULOIR_S, 4.2, 20.4, 49.4), [55.4, 30.4, 4.2, W]],
    haut_parleur: [...mur(QUAI_A, 4.35, 14.6, 40.4), ...mur(QUAI_B, 4.35, 3.4, 37.9), ...mur(SUD, 6.3, 14.4, 39.4)],
    // Sept mètres de haut, dans la grande salle seulement : plus bas, on les prendrait pour des passages.
    aeration: mur(SUD, 7.3, 4, 16.4, 24, 31.2, 39.4, 51.6),
    interphone: [...mur(HALL, P + 1.35, 15.2, 47.2).map(([x, y, z, d]): Pose => [x, y, z, d, 1, PILE]), ...mur(QUAI_A, P + 1.35, 29.2, 40.3).map(([x, y, z, d]): Pose => [x, y, z, d, 1, PILE]), ...mur(QUAI_B, P + 1.35, 11.6, 42.2).map(([x, y, z, d]): Pose => [x, y, z, d, 1, PILE])],
    lance: [...mur(SUD, P + 1.3, 17.7, 54.2), ...mur(QUAI_B, P + 1.3, 45.2, 54.3), ...mur(COULOIR_S, P + 1.3, 26.0)],
    secours: [[13.85, 29.3, P + 1.6, W], ...mur(FOND, P + 1.6, 52.2), ...mur(HALL, P + 1.6, 25.0)],
    secoursbloc: ([[9.9, 6.0, 4.15, S], [27.9, 6.0, 4.15, S], [42.1, 6.0, 4.15, S], [22.5, 25.0, 3.72, S], [5.4, 25.0, 3.72, S], [47.6, 25.0, 3.72, S], [7.6, 28.5, 3.5, S], [19.8, 28.5, 3.5, S], [35.2, 28.5, 3.5, S], [50.8, 28.5, 3.5, S]] as const).map(([x, y, z, d]): Pose => [x, y, z, d, 1, PILE]),
    boitier: [...mur(COULOIR_S, P + 1.5, 3.0, 16.4, 28.0, 37.2, 45.0), ...mur(QUAI_B, P + 1.6, 19.1), ...mur(FOND, P + 1.5, 13.0, 41.2)],
    gaine: [...mur(COULOIR_S, 4.28, 4, 15, 23, 31, 44), ...mur(FOND, 4.25, 16.6, 33.0)],
    descente: [...mur(SUD, P, 21.9, 38.0), [0.6, 24.2, P, E], [55.4, 24.2, P, W], [0.6, 7.2, P, E], [55.4, 10.0, P, W]],
    prise: [...mur(SUD, P + 0.35, 14.2, 22.2, 37.4), ...mur(COULOIR_S, P + 0.35, 7.6, 34.6), ...mur(FOND, P + 1.2, 10.0, 16.0, 45.0), ...mur(QUAI_B, P + 0.35, 10.6, 40.2)],
    pateres: mur(FOND, P + 1.85, 5.6, 8.1),
    etagere: [...mur(FOND, P + 1.45, 11.0, 21.4), ...mur(FOND, P + 1.35, 43.6)],
    outils: mur(FOND, P + 1.55, 18.4),
    soufflerie: mur(FOND, 2.95, 39.9),
    manometres: mur(FOND, 2.75, 25.0, 34.9),
    pupitre: mur(FOND, 2.78, 47),
    cles: mur(FOND, P + 1.6, 50.4),
    velo: mur(COULOIR_S, 2.86, 40.9, 42.2, 43.5),
    cadenas: [[26, 13.0, 6.0, E], [30, 12.4, 6.0, E], [30, 16.4, 6.0, E]],
  },
  dessins,
  collages,
  mobiles: [
    ...PARAPLUIES.map(([c, x, y, z], i): Mobile => ({ piece: `parapluie_${c}`, at: [x, y, z, i * 1.7, 1.05], axe: [1, 0, 0], balance: [0.055, 0.7 + (i % 4) * 0.13], phase: i * 1.3 })),
    { piece: "montgolfiere", at: [47.6, 9.0, 7.35, 0.4], axe: [0, 1, 0], balance: [0.35, 0.21] },
    { piece: "manege", at: [44.8, 21.4, 7.5, 0], axe: [0, 1, 0], tourne: 0.22 },
    { piece: "pales", at: [39.9, FOND[0], 2.95, S], tourne: -2.6 },
    { piece: "linge", at: [10.6, 26.9, 4.45, E], axe: [1, 0, 0], balance: [0.07, 0.9] },
    { piece: "linge", at: [13.2, 26.9, 4.4, W], axe: [1, 0, 0], balance: [0.06, 1.1], phase: 2 },
    ...PENDULES.flatMap(([x, y, z, d, k = 1]) => pendule(x, y, z, d, k)),
    ...pigeon(9.4, 12.6, 0.7, [11, 12.4, 5.03], 0), ...pigeon(9.0, 11.7, -1.9, [11, 11.2, 5.03], 1.2), ...pigeon(34.6, 13.0, 2.6, [30, 14.6, 6.0], 2.1),
    ...pigeon(43.2, 18.4, 0.2, [45, 19.2, 5.03], 0.6), ...pigeon(17.6, 23.6, 1.1, [11, 20.6, 5.03], 1.8),
  ],
  vapeurs: [[27.3, 28.0, 3.75, 0.7], [20, 15.5, 0.1, 1.9], [41, 15.5, 0.1, 1.9], [34.9, 32.0, 3.6, 0.8]],
};

/** La même station, refaite d'un seul tenant (art/blender/metro/kit.py) : elle apporte ses affiches et ses escaliers ; aux deux bouts des quais, une mosaïque à nommer. */
const JOUETS = /^(parapluie|montgolfiere|manege|linge)/;
export const STATION: Details = {
  ...METRO,
  pieces: { ...METRO.pieces, cadre: [] },
  collages: [
    ...collages.filter((c) => !anciens.has(c)),
    { image: "voile", x: 0.6, y: 7.6, z: 5.05, dir: E, l: 4.6 }, { image: "montagne", x: 55.4, y: 7.4, z: 5.05, dir: W, l: 4.6 },
    { image: "lune", x: 0.6, y: 20, z: 5.35, dir: E, l: 4 }, { image: "arbre", x: 55.4, y: 20, z: 5.35, dir: W, l: 4 },
  ],
  mobiles: METRO.mobiles.filter((m) => !JOUETS.test(m.piece)),
};
