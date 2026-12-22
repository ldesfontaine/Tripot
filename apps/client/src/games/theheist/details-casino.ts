import * as THREE from "three";
import { gentle } from "../common/prefs.js";

/*
 * Habillage du casino : détails sans collision, repères uniques par zone, luminaires commutables
 * (allumé/éteint par lampe ou par zone), boîtiers d'interrupteurs, conduits vers le disjoncteur
 * (34,17 ; 26,6) et quelques animations très légères (coupées au cran bas et si réduire les animations).
 * Repère des maps : x est, y nord, z haut ; Three.js : (x, z, -y).
 */

export interface MapDetails {
  /** Détails posés dans la scène (sans collision). */
  group: THREE.Group;
  /** Bascule entre cran haut/moyen et cran bas (coupe micro-détails et animations). */
  setLow(low: boolean): void;
  /** Allume ou éteint les éléments lumineux d'une zone (0..5). */
  setZoneLit(zone: number, on: boolean): void;
  /** Allume ou éteint une lampe par son indice dans la liste des lampes de la map. */
  setLampLit(index: number, on: boolean): void;
  /** Animation légère (sec = temps écoulé en secondes). */
  update(sec: number): void;
  /** Libère géométries, matériaux et textures propres (ne touche pas au matériau partagé). */
  dispose(): void;
}

/** Convertit un point du repère map (x est, y nord, z haut) en Three.js (x, z, -y). */
const tx = (x: number, y: number, z: number): [number, number, number] => [x, z, -y];

const cTmp = new THREE.Color();
const mTmp = new THREE.Matrix4();
const vTmp = new THREE.Vector3();
const qTmp = new THREE.Quaternion();
const sTmp = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);

/** Accumulateur léger pour fondre des centaines de petits volumes peints en un seul maillage. */
class MeshBag {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  glow: number[] = [];
  tint: number[] = [];

  /** Ajoute un parallélépipède (en repère map : centre x,y,z, dimensions dx,dy,dz, rotation yaw autour de Z). */
  box(x: number, y: number, z: number, dx: number, dy: number, dz: number, color: number, yaw = 0, glow = 0): void {
    const g = new THREE.BoxGeometry(dx, dz, dy);
    this.add(g, x, y, z, color, yaw, glow);
    g.dispose();
  }

  /** Ajoute un cylindre vertical (axe Z map = Y Three.js), base en z - h/2, sommet en z + h/2. */
  cyl(x: number, y: number, z: number, rBot: number, rTop: number, h: number, seg: number, color: number, glow = 0, rx = 0, rz = 0): void {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    this.add(g, x, y, z, color, 0, glow);
    g.dispose();
  }

  /** Ajoute une sphère basse définition (dômes, ampoules, boutons). */
  ball(x: number, y: number, z: number, r: number, seg: number, color: number, glow = 0): void {
    const g = new THREE.SphereGeometry(r, seg, Math.max(4, Math.ceil(seg * 0.6)));
    this.add(g, x, y, z, color, 0, glow);
    g.dispose();
  }

  private add(geo: THREE.BufferGeometry, x: number, y: number, z: number, color: number, yaw: number, glow: number): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position!;
    const n = g.attributes.normal!;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    cTmp.setHex(color);
    const [ox, oy, oz] = tx(x, y, z);
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i);
      const py = p.getY(i);
      const pz = p.getZ(i);
      this.pos.push(ox + px * cy + pz * sy, oy + py, oz - px * sy + pz * cy);
      const nx = n.getX(i);
      const ny = n.getY(i);
      const nz = n.getZ(i);
      this.nor.push(nx * cy + nz * sy, ny, -nx * sy + nz * cy);
      this.col.push(cTmp.r, cTmp.g, cTmp.b);
      this.glow.push(glow);
      this.tint.push(0);
    }
    if (g !== geo) g.dispose();
  }

  vertexCount(): number {
    return this.pos.length / 3;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute("glow", new THREE.BufferAttribute(new Float32Array(this.glow), 1));
    g.setAttribute("tint", new THREE.BufferAttribute(new Float32Array(this.tint), 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** Enregistrement d'une plage de sommets lumineux commutable (par zone et par indice de lampe). */
interface GlowSpan {
  start: number;
  count: number;
  zone: number;
  lamp: number;
  litColor: number;
  offColor: number;
  litGlow: number;
}

/** Accumulateur pour panneaux, affiches, tableaux, tapis et marquages tirés d'un seul atlas Canvas. */
class DecalBag {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];

  /**
   * Pose un rectangle texturé (tuile col, row dans une grille 4×4) face à une normale.
   * `face` : "N" (+Y), "S" (-Y), "E" (+X), "W" (-X), "U" (+Z sol).
   */
  quad(x: number, y: number, z: number, w: number, h: number, face: "N" | "S" | "E" | "W" | "U", col: number, row: number, rotU = 0): void {
    const hw = w / 2;
    const hh = h / 2;
    let pts: [number, number, number][];
    let n: [number, number, number];
    if (face === "N") {
      // Face regardant +Y map (-Z Three.js) : de droite à gauche en X pour que le texte reste à l'endroit.
      pts = [tx(x + hw, y, z - hh), tx(x - hw, y, z - hh), tx(x - hw, y, z + hh), tx(x + hw, y, z + hh)];
      n = [0, 0, -1];
    } else if (face === "S") {
      // Face regardant -Y map (+Z Three.js).
      pts = [tx(x - hw, y, z - hh), tx(x + hw, y, z - hh), tx(x + hw, y, z + hh), tx(x - hw, y, z + hh)];
      n = [0, 0, 1];
    } else if (face === "E") {
      // Face regardant +X map (+X Three.js).
      pts = [tx(x, y - hw, z - hh), tx(x, y + hw, z - hh), tx(x, y + hw, z + hh), tx(x, y - hw, z + hh)];
      n = [1, 0, 0];
    } else if (face === "W") {
      // Face regardant -X map (-X Three.js).
      pts = [tx(x, y + hw, z - hh), tx(x, y - hw, z - hh), tx(x, y - hw, z + hh), tx(x, y + hw, z + hh)];
      n = [-1, 0, 0];
    } else {
      // Face au sol (+Z map = +Y Three.js), w en X, h en Y.
      const c = Math.cos(rotU);
      const s = Math.sin(rotU);
      const p = (lx: number, ly: number): [number, number, number] => tx(x + lx * c - ly * s, y + lx * s + ly * c, z);
      pts = [p(-hw, -hh), p(hw, -hh), p(hw, hh), p(-hw, hh)];
      n = [0, 1, 0];
    }
    const pad = 0.004;
    const u0 = col * 0.25 + pad;
    const u1 = (col + 1) * 0.25 - pad;
    const v1 = 1 - row * 0.25 - pad;
    const v0 = 1 - (row + 1) * 0.25 + pad;
    const uvs: [number, number][] = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    for (const k of [0, 1, 2, 0, 2, 3] as const) {
      this.pos.push(...pts[k]!);
      this.nor.push(...n);
      this.uv.push(...uvs[k]!);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.computeBoundingSphere();
    return g;
  }
}

/** Atlas 1024×1024 (4×4 tuiles) d'affiches Art Déco, cadrans, tableaux, menus et signalétique. */
function makeCasinoAtlas(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = S * 4;
  c.height = S * 4;
  const g = c.getContext("2d")!;
  g.textAlign = "center";
  g.textBaseline = "middle";

  const tile = (col: number, row: number, draw: (ox: number, oy: number) => void): void => {
    const ox = col * S;
    const oy = row * S;
    g.save();
    g.beginPath();
    g.rect(ox, oy, S, S);
    g.clip();
    draw(ox, oy);
    g.restore();
  };

  const decoFrame = (ox: number, oy: number, bg: string, border: string): void => {
    g.fillStyle = bg;
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = border;
    g.lineWidth = 8;
    g.strokeRect(ox + 10, oy + 10, S - 20, S - 20);
    g.lineWidth = 3;
    g.strokeRect(ox + 20, oy + 20, S - 40, S - 40);
  };

  // (0,0) Affiche Art Déco GRAND SALON / ROULETTE
  tile(0, 0, (ox, oy) => {
    decoFrame(ox, oy, "#13352b", "#d6aa4e");
    g.strokeStyle = "#b88a36";
    g.lineWidth = 2;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      g.beginPath();
      g.moveTo(ox + 128, oy + 128);
      g.lineTo(ox + 128 + Math.cos(a) * 96, oy + 128 + Math.sin(a) * 96);
      g.stroke();
    }
    g.fillStyle = "#13352b";
    g.beginPath();
    g.arc(ox + 128, oy + 128, 56, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#e6be62";
    g.lineWidth = 5;
    g.stroke();
    g.fillStyle = "#f2dfb0";
    g.font = "800 26px sans-serif";
    g.fillText("ROULETTE", ox + 128, oy + 52);
    g.fillStyle = "#e6be62";
    g.font = "800 34px sans-serif";
    g.fillText("0 · 36", ox + 128, oy + 128);
    g.fillStyle = "#f2dfb0";
    g.font = "700 20px sans-serif";
    g.fillText("GRAND SALON", ox + 128, oy + 206);
  });

  // (1,0) Carte des cocktails / Miroir du Bar
  tile(1, 0, (ox, oy) => {
    decoFrame(ox, oy, "#1a141c", "#d6aa4e");
    g.fillStyle = "#e8c474";
    g.font = "800 28px sans-serif";
    g.fillText("LE BAR", ox + 128, oy + 54);
    g.strokeStyle = "#d6aa4e";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(ox + 48, oy + 78);
    g.lineTo(ox + 208, oy + 78);
    g.stroke();
    g.fillStyle = "#e9dcc0";
    g.font = "600 18px sans-serif";
    const lines = ["COCKTAILS", "CHAMPAGNE", "BOURBON", "EXPRESSO"];
    lines.forEach((l, i) => g.fillText(l, ox + 128, oy + 108 + i * 30));
  });

  // (2,0) Affiche Salle des Machines 777
  tile(2, 0, (ox, oy) => {
    decoFrame(ox, oy, "#3a1419", "#e0b34c");
    g.fillStyle = "#220c10";
    g.fillRect(ox + 34, oy + 82, 188, 86);
    g.strokeStyle = "#e0b34c";
    g.lineWidth = 3;
    g.strokeRect(ox + 34, oy + 82, 188, 86);
    g.fillStyle = "#ffda78";
    g.font = "900 58px sans-serif";
    g.fillText("7 7 7", ox + 128, oy + 128);
    g.fillStyle = "#f4e1b8";
    g.font = "800 22px sans-serif";
    g.fillText("MACHINES", ox + 128, oy + 52);
    g.fillText("SALLE OUEST", ox + 128, oy + 204);
  });

  // (3,0) Cadran d'horloge Art Déco
  tile(3, 0, (ox, oy) => {
    g.fillStyle = "#2a1e16";
    g.fillRect(ox, oy, S, S);
    g.fillStyle = "#f2e6cc";
    g.beginPath();
    g.arc(ox + 128, oy + 128, 112, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#c89b3c";
    g.lineWidth = 10;
    g.stroke();
    g.fillStyle = "#241914";
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 - Math.PI / 2;
      g.save();
      g.translate(ox + 128 + Math.cos(a) * 86, oy + 128 + Math.sin(a) * 86);
      g.rotate(a + Math.PI / 2);
      g.fillRect(k % 3 === 0 ? -4 : -2, -10, k % 3 === 0 ? 8 : 4, k % 3 === 0 ? 22 : 14);
      g.restore();
    }
    // Aiguilles à 23 h 10 (casino fermé)
    g.strokeStyle = "#201612";
    g.lineCap = "round";
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(ox + 128, oy + 128);
    g.lineTo(ox + 104, oy + 76);
    g.stroke();
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(ox + 128, oy + 128);
    g.lineTo(ox + 188, oy + 92);
    g.stroke();
    g.fillStyle = "#c89b3c";
    g.beginPath();
    g.arc(ox + 128, oy + 128, 10, 0, Math.PI * 2);
    g.fill();
  });

  // (0,1) Tableau Art Déco A : tours dorées sur nuit bleue
  tile(0, 1, (ox, oy) => {
    decoFrame(ox, oy, "#17243a", "#cfa246");
    g.fillStyle = "#233654";
    g.fillRect(ox + 26, oy + 26, S - 52, S - 52);
    g.fillStyle = "#d9ad52";
    g.beginPath();
    g.arc(ox + 128, oy + 92, 42, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#0e1726";
    for (const [bx, bw, bh] of [[42, 32, 110], [82, 40, 145], [130, 44, 165], [182, 34, 120]] as const) {
      g.fillRect(ox + bx, oy + 230 - bh, bw, bh);
      g.fillStyle = "#e6be68";
      for (let wy = 230 - bh + 12; wy < 218; wy += 18) g.fillRect(ox + bx + 8, oy + wy, bw - 16, 6);
      g.fillStyle = "#0e1726";
    }
  });

  // (1,1) Tableau Art Déco B : éventail or et bordeaux
  tile(1, 1, (ox, oy) => {
    decoFrame(ox, oy, "#3d161d", "#d6aa4e");
    g.strokeStyle = "#e2b95c";
    g.lineWidth = 4;
    for (let r = 34; r <= 170; r += 26) {
      g.beginPath();
      g.arc(ox + 128, oy + 226, r, Math.PI * 1.12, Math.PI * 1.88);
      g.stroke();
    }
    for (let k = -4; k <= 4; k++) {
      const a = -Math.PI / 2 + k * 0.24;
      g.beginPath();
      g.moveTo(ox + 128, oy + 226);
      g.lineTo(ox + 128 + Math.cos(a) * 180, oy + 226 + Math.sin(a) * 180);
      g.stroke();
    }
  });

  // (2,1) Plaque repère SALLE OUEST · MACHINES
  tile(2, 1, (ox, oy) => {
    decoFrame(ox, oy, "#163b2f", "#e0b34c");
    g.fillStyle = "#f6e5bc";
    g.font = "800 32px sans-serif";
    g.fillText("MACHINES", ox + 128, oy + 104);
    g.fillStyle = "#e0b34c";
    g.font = "700 22px sans-serif";
    g.fillText("AILE OUEST", ox + 128, oy + 158);
  });

  // (3,1) Plaque repère BAR & SALON · EST
  tile(3, 1, (ox, oy) => {
    decoFrame(ox, oy, "#42161c", "#e0b34c");
    g.fillStyle = "#f6e5bc";
    g.font = "800 32px sans-serif";
    g.fillText("BAR · SALON", ox + 128, oy + 104);
    g.fillStyle = "#e0b34c";
    g.font = "700 22px sans-serif";
    g.fillText("AILE EST", ox + 128, oy + 158);
  });

  // (0,2) Plaque repère BALCON VIP
  tile(0, 2, (ox, oy) => {
    decoFrame(ox, oy, "#182438", "#e0b34c");
    g.fillStyle = "#f6e5bc";
    g.font = "800 32px sans-serif";
    g.fillText("SALON VIP", ox + 128, oy + 104);
    g.fillStyle = "#e0b34c";
    g.font = "700 22px sans-serif";
    g.fillText("BALCON · ÉTAGE", ox + 128, oy + 158);
  });

  // (1,2) Tableau d'affichage du personnel (coulisses)
  tile(1, 2, (ox, oy) => {
    g.fillStyle = "#6c4d32";
    g.fillRect(ox, oy, S, S);
    g.fillStyle = "#9c754d";
    g.fillRect(ox + 12, oy + 12, S - 24, S - 24);
    // Feuilles épinglées
    const notes: [number, number, number, number, string][] = [
      [26, 28, 92, 108, "#efe7d2"], [132, 32, 96, 86, "#e6eef2"], [32, 150, 102, 78, "#f5e3b0"], [146, 134, 82, 92, "#efe7d2"],
    ];
    for (const [nx, ny, nw, nh, col] of notes) {
      g.fillStyle = col;
      g.fillRect(ox + nx, oy + ny, nw, nh);
      g.fillStyle = "#b8362a";
      g.beginPath();
      g.arc(ox + nx + nw / 2, oy + ny + 10, 5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#55504a";
      for (let ly = ny + 26; ly < ny + nh - 12; ly += 14) g.fillRect(ox + nx + 10, oy + ly, nw - 20, 4);
    }
  });

  // (2,2) Panneau électrique HAUTE TENSION (près du disjoncteur)
  tile(2, 2, (ox, oy) => {
    g.fillStyle = "#e5b62c";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#1b1c1e";
    g.lineWidth = 14;
    g.strokeRect(ox + 10, oy + 10, S - 20, S - 20);
    g.fillStyle = "#1b1c1e";
    g.beginPath();
    g.moveTo(ox + 144, oy + 42);
    g.lineTo(ox + 92, oy + 132);
    g.lineTo(ox + 128, oy + 132);
    g.lineTo(ox + 112, oy + 206);
    g.lineTo(ox + 166, oy + 114);
    g.lineTo(ox + 130, oy + 114);
    g.closePath();
    g.fill();
    g.font = "900 22px sans-serif";
    g.fillText("TABLEAU", ox + 128, oy + 226);
  });

  // (3,2) Plaque sécurité COFFRE / PERSONNEL
  tile(3, 2, (ox, oy) => {
    g.fillStyle = "#262a30";
    g.fillRect(ox, oy, S, S);
    g.fillStyle = "#a82d26";
    g.fillRect(ox + 14, oy + 14, S - 28, 72);
    g.strokeStyle = "#d0d4d8";
    g.lineWidth = 4;
    g.strokeRect(ox + 14, oy + 14, S - 28, S - 28);
    g.fillStyle = "#f5f2eb";
    g.font = "800 30px sans-serif";
    g.fillText("COFFRE", ox + 128, oy + 52);
    g.font = "700 24px sans-serif";
    g.fillText("ACCÈS", ox + 128, oy + 140);
    g.fillText("RESTREINT", ox + 128, oy + 184);
  });

  // (0,3) Plaque SORTIE (émeraude et or)
  tile(0, 3, (ox, oy) => {
    decoFrame(ox, oy, "#174d35", "#e2f5e6");
    g.fillStyle = "#e8fff0";
    g.font = "900 44px sans-serif";
    g.fillText("SORTIE", ox + 128, oy + 128);
  });

  // (1,3) Tapis d'accueil velours et galon or
  tile(1, 3, (ox, oy) => {
    decoFrame(ox, oy, "#2c1116", "#b88a38");
    g.strokeStyle = "#8c6626";
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(ox + 128, oy + 36);
    g.lineTo(ox + 218, oy + 128);
    g.lineTo(ox + 128, oy + 220);
    g.lineTo(ox + 38, oy + 128);
    g.closePath();
    g.stroke();
  });

  // (2,3) Zébra sécurité jaune/noir (devant la grille du coffre)
  tile(2, 3, (ox, oy) => {
    g.fillStyle = "#d4a62a";
    g.fillRect(ox, oy, S, S);
    g.fillStyle = "#1c1d20";
    for (let k = -S; k < S * 2; k += 44) {
      g.beginPath();
      g.moveTo(ox + k, oy);
      g.lineTo(ox + k + 22, oy);
      g.lineTo(ox + k - S + 22, oy + S);
      g.lineTo(ox + k - S, oy + S);
      g.closePath();
      g.fill();
    }
  });

  // (3,3) Grille d'aération / trappe technique
  tile(3, 3, (ox, oy) => {
    g.fillStyle = "#484d54";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#2b2e33";
    g.lineWidth = 8;
    g.strokeRect(ox + 8, oy + 8, S - 16, S - 16);
    g.fillStyle = "#1b1d20";
    for (let ly = 26; ly < S - 22; ly += 22) g.fillRect(ox + 22, oy + ly, S - 44, 11);
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Palette sobre du casino : laiton, noyer, marbre, verre, acier technique. */
const C = {
  brass: 0xc89b3c,
  brassDark: 0x8f6b24,
  walnut: 0x3b2318,
  walnutLit: 0x563424,
  cream: 0xe6dac2,
  velvet: 0x6e1a22,
  emerald: 0x1e6046,
  gold: 0xe5b84b,
  silver: 0xbcc4ca,
  steel: 0x4b525a,
  steelDark: 0x2c3138,
  copper: 0x9c5a38,
  glass: 0xb4cfd8,
  bottleG: 0x255a3b,
  bottleA: 0xa65f22,
  bottleR: 0x7d1c24,
  card: 0xf4eee0,
  chipR: 0xb82e2a,
  chipB: 0x25548c,
  chipG: 0x24724a,
  chipW: 0xeee6d4,
  warmBulb: 0xffe4ad,
  offBulb: 0x564e44,
  exitGlow: 0x9ce8b4,
  exitOff: 0x2e4536,
  redLed: 0xe83b2e,
} as const;

/** Ajoute un tas de jetons de poker sur une table. */
function chipStack(b: MeshBag, x: number, y: number, z: number, count: number, color: number): void {
  const h = count * 0.012;
  b.cyl(x, y, z + h / 2, 0.028, 0.028, h, 8, color);
  b.cyl(x, y, z + h + 0.002, 0.02, 0.02, 0.004, 8, C.chipW);
}

/** Ajoute un verre (coupe ou tumbler) sur un comptoir ou une table. */
function drinkGlass(b: MeshBag, x: number, y: number, z: number, tall: boolean, liquid: number): void {
  if (tall) {
    b.cyl(x, y, z + 0.004, 0.032, 0.028, 0.008, 8, C.glass);
    b.cyl(x, y, z + 0.052, 0.006, 0.006, 0.09, 6, C.glass);
    b.cyl(x, y, z + 0.125, 0.014, 0.034, 0.065, 8, liquid);
  } else {
    b.cyl(x, y, z + 0.042, 0.028, 0.032, 0.084, 8, C.glass);
    b.cyl(x, y, z + 0.032, 0.024, 0.026, 0.04, 8, liquid);
  }
}

/** Ajoute une bouteille (vin, bourbon ou champagne). */
function bottle(b: MeshBag, x: number, y: number, z: number, color: number, h = 0.28): void {
  b.cyl(x, y, z + h * 0.34, 0.036, 0.035, h * 0.68, 8, color);
  b.cyl(x, y, z + h * 0.78, 0.034, 0.014, h * 0.2, 8, color);
  b.cyl(x, y, z + h * 0.94, 0.014, 0.014, h * 0.12, 8, C.gold);
  b.cyl(x, y, z + h * 0.38, 0.037, 0.037, h * 0.26, 8, C.cream);
}

/** Ajoute un seau à champagne en argent avec une bouteille inclinée. */
function champagneBucket(b: MeshBag, x: number, y: number, z: number): void {
  b.cyl(x, y, z + 0.11, 0.08, 0.105, 0.22, 10, C.silver);
  b.cyl(x, y, z + 0.215, 0.095, 0.095, 0.015, 10, C.glass);
  b.cyl(x + 0.02, y, z + 0.24, 0.034, 0.016, 0.18, 8, C.bottleG, 0, 0, -0.22);
  b.cyl(x + 0.042, y, z + 0.33, 0.015, 0.015, 0.06, 8, C.gold, 0, 0, -0.22);
}

/** Ajoute un encadrement de porte Art Déco en laiton et noyer (sans bloquer le passage). */
function doorFrameX(b: MeshBag, x0: number, x1: number, y: number, z0: number, z1: number, thick = 0.36): void {
  const t = 0.08;
  b.box(x0 + t / 2, y, (z0 + z1) / 2, t, thick, z1 - z0, C.walnut);
  b.box(x1 - t / 2, y, (z0 + z1) / 2, t, thick, z1 - z0, C.walnut);
  b.box((x0 + x1) / 2, y, z1 - 0.05, x1 - x0 + 0.16, thick + 0.06, 0.12, C.brass);
  b.box((x0 + x1) / 2, y, z1 + 0.06, (x1 - x0) * 0.7, thick + 0.04, 0.08, C.walnutLit);
}

function doorFrameY(b: MeshBag, y0: number, y1: number, x: number, z0: number, z1: number, thick = 0.36): void {
  const t = 0.08;
  b.box(x, y0 + t / 2, (z0 + z1) / 2, thick, t, z1 - z0, C.walnut);
  b.box(x, y1 - t / 2, (z0 + z1) / 2, thick, t, z1 - z0, C.walnut);
  b.box(x, (y0 + y1) / 2, z1 - 0.05, thick + 0.06, y1 - y0 + 0.16, 0.12, C.brass);
  b.box(x, (y0 + y1) / 2, z1 + 0.06, thick + 0.04, (y1 - y0) * 0.7, 0.08, C.walnutLit);
}

/** Ajoute un cadre mouluré en laiton autour d'une affiche/tableau. */
function frame(b: MeshBag, d: DecalBag, x: number, y: number, z: number, w: number, h: number, face: "N" | "S" | "E" | "W", col: number, row: number, trim: number = C.brass): void {
  const off = 0.032;
  const dx = face === "E" ? off : face === "W" ? -off : 0;
  const dy = face === "N" ? off : face === "S" ? -off : 0;
  const flatX = face === "E" || face === "W";
  b.box(x + dx * 0.45, y + dy * 0.45, z, flatX ? 0.03 : w + 0.1, flatX ? w + 0.1 : 0.03, h + 0.1, trim);
  d.quad(x + dx, y + dy, z, w, h, face, col, row);
}

/** Ajoute une applique murale Art Déco (corps laiton dans `core`, globe commutable dans `glow`). */
function sconce(core: MeshBag, glow: MeshBag, spans: GlowSpan[], x: number, y: number, z: number, face: "N" | "S" | "E" | "W", zone: number, lamp: number): void {
  const nx = face === "E" ? 1 : face === "W" ? -1 : 0;
  const ny = face === "N" ? 1 : face === "S" ? -1 : 0;
  const flatX = nx !== 0;
  core.box(x + nx * 0.02, y + ny * 0.02, z, flatX ? 0.04 : 0.14, flatX ? 0.14 : 0.04, 0.28, C.brass);
  core.box(x + nx * 0.08, y + ny * 0.08, z - 0.08, flatX ? 0.12 : 0.08, flatX ? 0.08 : 0.12, 0.04, C.brassDark);
  const start = glow.vertexCount();
  glow.cyl(x + nx * 0.12, y + ny * 0.12, z + 0.06, 0.055, 0.075, 0.22, 8, C.warmBulb, 0.85);
  spans.push({ start, count: glow.vertexCount() - start, zone, lamp, litColor: C.warmBulb, offColor: C.offBulb, litGlow: 0.85 });
}

/** Ajoute un boîtier d'interrupteur mural visible (plaque laiton, levier, témoin lumineux). */
function wallSwitch(core: MeshBag, glow: MeshBag, spans: GlowSpan[], x: number, y: number, z: number, face: "N" | "S" | "E" | "W", zone: number): void {
  const nx = face === "E" ? 1 : face === "W" ? -1 : 0;
  const ny = face === "N" ? 1 : face === "S" ? -1 : 0;
  const flatX = nx !== 0;
  core.box(x + nx * 0.015, y + ny * 0.015, z, flatX ? 0.03 : 0.14, flatX ? 0.14 : 0.03, 0.2, C.brass);
  core.box(x + nx * 0.032, y + ny * 0.032, z - 0.01, flatX ? 0.025 : 0.04, flatX ? 0.04 : 0.025, 0.065, C.walnut);
  const start = glow.vertexCount();
  glow.box(x + nx * 0.032, y + ny * 0.032, z + 0.06, flatX ? 0.015 : 0.045, flatX ? 0.045 : 0.015, 0.025, C.exitGlow, 0, 0.9);
  spans.push({ start, count: glow.vertexCount() - start, zone, lamp: -1, litColor: C.exitGlow, offColor: C.redLed, litGlow: 0.9 });
}

/** Construit tout l'habillage du casino. */
export function buildCasinoDetails(material: THREE.Material): MapDetails {
  const core = new MeshBag();
  const rich = new MeshBag();
  const glow = new MeshBag();
  const decals = new DecalBag();
  const spans: GlowSpan[] = [];

  const addGlow = (zone: number, lamp: number, litColor: number, offColor: number, litGlow: number, build: () => void): void => {
    const start = glow.vertexCount();
    build();
    spans.push({ start, count: glow.vertexCount() - start, zone, lamp, litColor, offColor, litGlow });
  };

  // =================================================================================================
  // 1. GRANDE SALLE CENTRALE (x = 12..34, y = 8..28) — Repère : couronne Art Déco + horloge 4 faces
  // =================================================================================================

  // Encadrements Art Déco des grandes ouvertures donnant sur la salle
  doorFrameX(core, 20, 26, 8, 0, 2.8);
  doorFrameY(core, 11, 14, 12, 0, 2.8);
  doorFrameY(core, 21.5, 24.5, 12, 0, 2.8);
  doorFrameY(core, 11.5, 14.5, 34, 0, 2.8);
  doorFrameY(core, 22, 25, 34, 0, 2.8);
  doorFrameX(core, 13, 14.6, 28, 0, 2.4);
  doorFrameX(core, 31.4, 33, 28, 0, 2.4);

  // Repère central : couronne dorée + 4 cadrans d'horloge sur la colonne du podium (23, 18, z=3.2)
  core.box(23, 18, 3.2, 1.32, 1.32, 0.88, C.walnut);
  core.box(23, 18, 2.72, 1.44, 1.44, 0.12, C.brass);
  core.box(23, 18, 3.68, 1.44, 1.44, 0.12, C.brass);
  for (const [fx, fy, face] of [[23, 17.34, "S"], [23, 18.66, "N"], [22.34, 18, "W"], [23.66, 18, "E"]] as const) {
    frame(core, decals, fx, fy, 3.2, 0.72, 0.72, face, 3, 0, C.gold);
  }
  // Angles du podium (21..25, 16..20, z=0.8) : petits plots laiton, sans jamais empiéter devant la cible (23, 15.2)
  for (const px of [21.22, 24.78]) for (const py of [16.22, 19.78]) {
    core.box(px, py, 0.85, 0.24, 0.24, 0.1, C.brass);
    rich.cyl(px, py, 0.98, 0.07, 0.09, 0.16, 8, C.walnut);
  }

  // Lampes suspendues cassables au-dessus des 4 tables de jeu (indices 1..4, zone 0)
  for (const [lx, ly, idx] of [[17.2, 14.2, 1], [29.2, 20.8, 2], [17.1, 21.0, 3], [29.1, 14.8, 4]] as const) {
    core.cyl(lx, ly, 3.95, 0.02, 0.02, 0.85, 6, C.brassDark);
    core.cyl(lx, ly, 3.45, 0.42, 0.16, 0.22, 12, C.emerald);
    core.cyl(lx, ly, 3.35, 0.43, 0.43, 0.03, 12, C.brass);
    addGlow(0, idx, C.warmBulb, C.offBulb, 0.9, () => {
      glow.ball(lx, ly, 3.36, 0.1, 8, C.warmBulb, 0.9);
    });
  }

  // Habillage des 2 tables de roulette (z=0.85) : piles de jetons, râteau de croupier, verres
  for (const [rx, ry] of [[17.2, 14.2], [29.2, 20.8]] as const) {
    chipStack(core, rx - 0.65, ry + 0.25, 0.85, 6, C.chipR);
    chipStack(core, rx - 0.56, ry + 0.34, 0.85, 4, C.chipB);
    chipStack(core, rx + 0.62, ry - 0.3, 0.85, 5, C.gold);
    rich.box(rx + 0.35, ry + 0.55, 0.87, 0.68, 0.025, 0.02, C.brass, 0.4);
    rich.box(rx + 0.66, ry + 0.68, 0.875, 0.03, 0.16, 0.03, C.brass, 0.4);
    drinkGlass(rich, rx - 0.78, ry - 0.28, 0.85, false, C.bottleA);
    drinkGlass(rich, rx + 0.72, ry + 0.18, 0.85, true, C.gold);
  }

  // Habillage des 4 tables de cartes de la grande salle (z=0.85) : sabot, cartes, jetons, seau à champagne
  const cardTables: [number, number][] = [[17.1, 21.0], [29.1, 14.8], [23.0, 11.8], [23.0, 24.2]];
  cardTables.forEach(([cx, cy], i) => {
    core.box(cx - 0.52, cy + 0.18, 0.91, 0.16, 0.26, 0.12, C.walnut); // Sabot de cartes
    core.box(cx + 0.06, cy + 0.22, 0.87, 0.42, 0.14, 0.04, C.brassDark); // Rack de jetons croupier
    chipStack(core, cx - 0.24, cy - 0.18, 0.85, 5, C.chipR);
    chipStack(core, cx - 0.14, cy - 0.24, 0.85, 3, C.chipG);
    chipStack(core, cx + 0.36, cy - 0.16, 0.85, 4, C.chipB);
    // Cartes posées à plat sur le tapis
    for (let k = 0; k < 4; k++) {
      rich.box(cx - 0.22 + k * 0.14, cy - 0.02 + (k % 2) * 0.04, 0.855, 0.065, 0.095, 0.008, C.card, (k - 1.5) * 0.18);
    }
    if (i % 2 === 0) champagneBucket(rich, cx + 0.64, cy + 0.12, 0.85);
    else drinkGlass(rich, cx + 0.62, cy - 0.18, 0.85, false, C.bottleA);
  });

  // Tableaux, affiches & appliques sur les murs de la grande salle
  frame(core, decals, 12.16, 17.8, 2.0, 1.3, 1.0, "E", 2, 1); // Plaque MACHINES AILE OUEST
  frame(core, decals, 33.84, 18.2, 2.0, 1.3, 1.0, "W", 3, 1); // Plaque BAR · SALON AILE EST
  frame(core, decals, 16.5, 8.16, 2.0, 1.15, 1.35, "N", 0, 0); // Affiche Roulette
  frame(core, decals, 29.5, 8.16, 2.0, 1.15, 1.35, "N", 0, 1); // Tableau Art Déco
  frame(core, decals, 19.6, 27.84, 2.0, 1.15, 1.35, "S", 1, 1); // Tableau Éventail
  frame(core, decals, 26.4, 27.84, 2.0, 1.15, 1.35, "S", 0, 0); // Affiche Roulette
  for (const [sx, sy, face] of [[12.16, 15.8, "E"], [12.16, 20.0, "E"], [33.84, 16.2, "W"], [33.84, 20.4, "W"]] as const) {
    sconce(core, glow, spans, sx, sy, 2.15, face, 0, 0);
  }
  // Boîtier interrupteur Zone 0 (Grande salle)
  wallSwitch(core, glow, spans, 12.16, 14.8, 1.35, "E", 0);

  // =================================================================================================
  // 2. SALLE DES MACHINES — AILE OUEST (x = 0.6..12, y = 8..28) — Repère : 777 & bancs numérotés
  // =================================================================================================

  // Décor sur les 4 rangées bois (y = 12, 16.4, 20.8, 25 ; x = 3.6..8.6 ; dessus z = 1.3)
  const bankYs = [12, 16.4, 20.8, 25] as const;
  bankYs.forEach((by, i) => {
    // Rampe laiton & bande lumineuse basse le long de chaque séparateur
    core.box(6.1, by, 1.36, 4.9, 0.08, 0.04, C.brass);
    for (const px of [3.8, 6.1, 8.4]) core.cyl(px, by, 1.33, 0.025, 0.025, 0.08, 6, C.brassDark);
    // Panneau numéroté en bout de rangée (repère rapide entre allées)
    core.cyl(8.45, by, 1.68, 0.022, 0.022, 0.72, 6, C.brass);
    core.box(8.45, by, 2.06, 0.075, 0.48, 0.36, C.brass);
    core.box(8.45, by, 2.06, 0.095, 0.4, 0.28, C.emerald);
    addGlow(1, i < 2 ? 6 : 7, C.warmBulb, C.offBulb, 0.6, () => {
      glow.box(6.1, by, 1.32, 4.6, 0.14, 0.025, C.warmBulb, 0, 0.6);
    });
    // Petits gobelets à jetons & verres oubliés sur la tablette
    rich.cyl(4.4 + (i % 2) * 0.6, by, 1.37, 0.04, 0.055, 0.12, 8, C.steel);
    drinkGlass(rich, 7.2 - (i % 2) * 0.5, by, 1.3, false, C.bottleA);
    chipStack(rich, 5.4, by + 0.06, 1.3, 4, i % 2 ? C.chipR : C.gold);
  });

  // Affiches & tableaux sur les grands murs nus de la salle des machines
  for (const wy of [11.5, 16.5, 21.5]) {
    frame(core, decals, 0.61, wy, 2.05, 1.25, 1.4, "E", wy === 16.5 ? 2 : 0, wy === 16.5 ? 0 : 1);
    sconce(core, glow, spans, 0.61, wy + 2.3, 2.15, "E", 1, wy < 18 ? 6 : 7);
  }
  frame(core, decals, 6.2, 8.16, 2.05, 1.5, 1.2, "N", 2, 0); // Grande affiche 777 mur sud
  frame(core, decals, 9.2, 27.84, 2.05, 1.4, 1.1, "S", 2, 1); // Plaque MACHINES AILE OUEST
  // Boîtier interrupteur Zone 1 (Machines)
  wallSwitch(core, glow, spans, 11.84, 14.8, 1.35, "W", 1);

  // Repère SORTIE OUEST (1.9, 26.4) : cadre de porte & veilleuse verte haute (sol dégagé sur 1,5 m)
  frame(core, decals, 0.62, 26.4, 2.65, 0.9, 0.32, "E", 0, 3, C.emerald);
  addGlow(1, 8, C.exitGlow, C.exitOff, 0.85, () => {
    glow.box(0.68, 26.4, 2.88, 0.08, 0.52, 0.08, C.exitGlow, 0, 0.85);
  });
  // Petits passages de câbles plats au sol entre les rangées (dans l'axe des bancs, 1,5 cm d'épaisseur)
  for (const by of [14.2, 18.6, 23.0]) rich.box(6.1, by, 0.009, 1.4, 0.18, 0.016, C.steelDark);

  // =================================================================================================
  // 3. BAR & SALON — AILE EST (x = 34..45.4, y = 8..28) — Repère : comptoir garni + conduits disjoncteur
  // =================================================================================================

  // Comptoir du bar (x = 42.4..43.2, y = 12..24, z = 1.1) : tireuse laiton, bouteilles, verres, shaker, expresso
  // Repose-pieds en laiton au ras du comptoir côté client
  core.cyl(42.26, 18.0, 0.14, 0.022, 0.022, 11.4, 8, C.brass, 0, Math.PI / 2);
  // Tireuse à bière Art Déco en laiton au centre du comptoir
  core.box(42.75, 17.5, 1.13, 0.44, 0.26, 0.06, C.brassDark);
  core.cyl(42.75, 17.5, 1.36, 0.055, 0.045, 0.42, 8, C.brass);
  for (const dy of [-0.1, 0, 0.1]) {
    core.box(42.68, 17.5 + dy, 1.52, 0.14, 0.025, 0.03, C.brass);
    core.cyl(42.62, 17.5 + dy, 1.59, 0.016, 0.02, 0.12, 6, C.walnut);
  }
  // Machine à expresso en cuivre et laiton (y = 14.2, source de vapeur légère)
  core.box(42.85, 14.2, 1.32, 0.42, 0.56, 0.44, C.copper);
  core.box(42.66, 14.2, 1.42, 0.08, 0.46, 0.16, C.brass);
  core.cyl(42.85, 14.2, 1.62, 0.1, 0.08, 0.16, 10, C.brass);
  // Groupes de bouteilles, shaker, seau à glace et verres le long des 12 m de comptoir
  const barBottles: [number, number, number][] = [
    [42.92, 12.8, C.bottleG], [42.96, 13.05, C.bottleA], [42.88, 13.25, C.bottleR],
    [42.95, 15.6, C.bottleA], [42.9, 15.85, C.bottleG], [42.96, 16.05, C.bottleR],
    [42.94, 19.2, C.bottleG], [42.88, 19.48, C.bottleA], [42.96, 19.72, C.bottleR],
    [42.92, 21.8, C.bottleR], [42.95, 22.1, C.bottleG], [42.88, 22.35, C.bottleA],
  ];
  for (const [bx, by, bc] of barBottles) bottle(core, bx, by, 1.1, bc);
  champagneBucket(core, 42.75, 20.6, 1.1);
  core.cyl(42.72, 18.6, 1.21, 0.04, 0.032, 0.22, 8, C.silver); // Shaker cocktail
  for (const [gx, gy, tall, liq] of [
    [42.58, 13.5, true, C.gold], [42.6, 16.4, false, C.bottleA], [42.56, 16.7, true, C.bottleR],
    [42.58, 18.2, false, C.bottleA], [42.62, 20.1, true, C.gold], [42.58, 22.9, false, C.bottleA],
  ] as const) {
    drinkGlass(rich, gx, gy, 1.1, tall, liq);
  }
  // Porte-verres suspendu en laiton au-dessus du comptoir (z = 2.55)
  core.box(42.8, 17.5, 2.58, 0.56, 6.2, 0.05, C.brass);
  for (const ry of [14.8, 17.5, 20.2]) core.cyl(42.8, ry, 2.98, 0.018, 0.018, 0.8, 6, C.brassDark);
  addGlow(2, 9, C.warmBulb, C.offBulb, 0.85, () => {
    for (const ry of [15.4, 17.5, 19.6]) glow.ball(42.8, ry, 2.48, 0.075, 8, C.warmBulb, 0.85);
  });

  // Table basse du salon Est (38.45..39.55, 18.6..20.6, z = 0.85) : carafe, verres, lampe laiton, cartes
  core.cyl(39.0, 19.6, 1.0, 0.06, 0.05, 0.3, 8, C.brass);
  core.cyl(39.0, 19.6, 1.16, 0.16, 0.09, 0.14, 10, C.emerald);
  addGlow(2, 10, C.warmBulb, C.offBulb, 0.85, () => {
    glow.ball(39.0, 19.6, 1.11, 0.055, 8, C.warmBulb, 0.85);
  });
  bottle(rich, 38.8, 19.05, 0.85, C.bottleA, 0.24);
  drinkGlass(rich, 39.18, 19.0, 0.85, false, C.bottleA);
  drinkGlass(rich, 38.85, 20.15, 0.85, true, C.gold);
  chipStack(rich, 39.2, 20.05, 0.85, 4, C.chipR);

  // Carte des cocktails & tableaux sur les murs nus de l'aile Est
  frame(core, decals, 45.38, 22.4, 2.05, 1.35, 1.45, "W", 1, 0); // Carte LE BAR
  frame(core, decals, 45.38, 10.2, 2.05, 1.2, 1.35, "W", 1, 1); // Tableau Éventail
  frame(core, decals, 39.5, 8.16, 2.05, 1.3, 1.1, "N", 3, 1); // Plaque BAR · SALON
  frame(core, decals, 39.5, 27.84, 2.05, 1.4, 1.2, "S", 0, 1); // Tableau Art Déco
  sconce(core, glow, spans, 34.16, 18.2, 2.15, "E", 2, 10);
  sconce(core, glow, spans, 45.38, 24.4, 2.15, "W", 2, 9);
  // Boîtier interrupteur Zone 2 (Bar)
  wallSwitch(core, glow, spans, 34.16, 15.1, 1.35, "E", 2);

  // CONDUITS ÉLECTRIQUES & SIGNALÉTIQUE VERS LE DISJONCTEUR (34.17, 26.6, z=1..1.9)
  // Laisse 1,5 m totalement libre devant le tableau ; les conduits descendent du plafond au-dessus de z=1,95
  for (const dy of [-0.14, 0, 0.14]) {
    core.cyl(34.2, 26.6 + dy, 2.68, 0.022, 0.022, 1.42, 6, C.steel);
  }
  // Chemin de câbles courant le long du plafond du mur x=34 de y=22 à y=27.8 pour guider l'œil vers le disjoncteur
  core.box(34.26, 25.0, 3.22, 0.14, 5.4, 0.06, C.steelDark);
  core.box(34.2, 26.6, 2.04, 0.1, 0.56, 0.08, C.steel); // Boîte de jonction au-dessus du disjoncteur
  frame(core, decals, 34.17, 25.85, 2.15, 0.42, 0.42, "E", 2, 2, C.steelDark); // Panneau jaune HAUTE TENSION

  // Repère SORTIE EST (44, 26.2) : plaque haute & veilleuse verte (sol dégagé sur 1,5 m)
  frame(core, decals, 45.38, 26.2, 2.65, 0.9, 0.32, "W", 0, 3, C.emerald);
  addGlow(2, 11, C.exitGlow, C.exitOff, 0.85, () => {
    glow.box(45.32, 26.2, 2.88, 0.08, 0.52, 0.08, C.exitGlow, 0, 0.85);
  });

  // =================================================================================================
  // 4. BALCON SUPÉRIEUR VIP (z = 3.6) — Repère : Bar Champagne Sud & Loges VIP
  // =================================================================================================

  // Bar VIP Sud (x = 19..27, y = 3.4..4.2, z = 4.7) : seaux à champagne, flûtes, bouteilles, lampes
  for (const bx of [20.2, 23.0, 25.8]) {
    core.cyl(bx, 3.8, 4.86, 0.055, 0.045, 0.32, 8, C.brass);
    core.cyl(bx, 3.8, 5.04, 0.15, 0.09, 0.14, 10, C.velvet);
    addGlow(3, 14, C.warmBulb, C.offBulb, 0.85, () => {
      glow.ball(bx, 3.8, 4.99, 0.05, 8, C.warmBulb, 0.85);
    });
  }
  champagneBucket(core, 21.5, 3.8, 4.7);
  champagneBucket(core, 24.5, 3.8, 4.7);
  for (const [bx, bc] of [[19.5, C.bottleG], [19.72, C.bottleA], [22.2, C.bottleG], [23.8, C.bottleR], [26.4, C.bottleG], [26.62, C.bottleA]] as const) {
    bottle(core, bx, 3.65, 4.7, bc);
  }
  for (const gx of [21.1, 21.85, 22.6, 24.15, 24.85, 25.3]) drinkGlass(rich, gx, 3.96, 4.7, true, C.gold);

  // Tableaux et plaques VIP sur les murs et cloisons du balcon (z = 3.6..7.2)
  frame(core, decals, 23.0, 0.62, 5.45, 1.8, 1.1, "N", 0, 2); // SALON VIP · BALCON
  frame(core, decals, 11.2, 0.62, 5.45, 1.25, 1.4, "N", 0, 1);
  frame(core, decals, 35.0, 0.62, 5.45, 1.25, 1.4, "N", 1, 1);
  frame(core, decals, 0.62, 16.0, 5.45, 1.35, 1.45, "E", 0, 1);
  frame(core, decals, 45.38, 18.6, 5.45, 1.35, 1.45, "W", 1, 1);
  frame(core, decals, 23.7, 30.94, 5.45, 1.6, 1.15, "S", 0, 2);
  // Cloisons du balcon (y = 12, 20 ouest ; y = 16, 23 est) : baguettes dorées et appliques
  for (const [cx, cy] of [[6.2, 11.88], [6.2, 19.88], [40.0, 15.88], [40.0, 22.88]] as const) {
    core.box(cx, cy, 4.9, 3.6, 0.04, 0.06, C.brass);
    core.box(cx, cy, 5.72, 4.2, 0.06, 0.08, C.brass);
  }
  // Coussins velours sur les canapés du balcon nord (20..22.4 et 25..27.4, y=29.4..30.3, z=3.6)
  for (const sx of [20.5, 21.8, 25.6, 26.9]) rich.box(sx, 29.95, 4.14, 0.38, 0.2, 0.34, C.gold, 0.12);
  // Appliques balcon & boîtier interrupteur Zone 3 (haut escalier ouest)
  for (const [sx, sy, face, lIdx] of [[0.62, 13.8, "E", 12], [0.62, 18.2, "E", 12], [45.38, 14.0, "W", 13], [45.38, 21.0, "W", 13], [17.5, 30.94, "S", 15], [29.5, 30.94, "S", 15]] as const) {
    sconce(core, glow, spans, sx, sy, 5.55, face, 3, lIdx);
  }
  wallSwitch(core, glow, spans, 13.2, 30.94, 4.95, "S", 3);

  // =================================================================================================
  // 5. HALL D'ENTRÉE (y = 0.6..8, Grande zone) — Repère : Horloge d'accueil, tapis & comptoirs garnis
  // =================================================================================================

  // Tapis d'accueil sur l'allée de marbre & devant l'arche CASINO
  decals.quad(23.0, 6.9, 0.016, 3.4, 1.5, "U", 1, 3);
  decals.quad(23.0, 1.6, 0.016, 3.2, 1.4, "U", 1, 3);
  // Comptoirs d'accueil (14..18 et 28..32, y=2.6..3.4, z=1.1) : sonnettes laiton, registres, lampes
  for (const rx of [16.0, 30.0]) {
    core.box(rx - 0.85, 3.0, 1.13, 0.42, 0.32, 0.05, C.walnut); // Registre cuir
    core.box(rx - 0.85, 3.0, 1.16, 0.36, 0.26, 0.015, C.card);
    core.cyl(rx + 0.15, 2.85, 1.14, 0.06, 0.045, 0.07, 10, C.brass); // Sonnette de réception
    core.cyl(rx + 1.05, 3.05, 1.26, 0.055, 0.045, 0.32, 8, C.brass);
    core.cyl(rx + 1.05, 3.05, 1.44, 0.15, 0.09, 0.14, 10, C.emerald);
    addGlow(4, 16, C.warmBulb, C.offBulb, 0.8, () => {
      glow.ball(rx + 1.05, 3.05, 1.39, 0.05, 8, C.warmBulb, 0.8);
    });
  }
  // Affiches & tableaux encadrant l'arche CASINO (y = 7.84)
  frame(core, decals, 15.8, 7.84, 2.0, 1.3, 1.45, "S", 0, 0);
  frame(core, decals, 30.2, 7.84, 2.0, 1.3, 1.45, "S", 0, 1);
  frame(core, decals, 23.0, 0.62, 2.15, 1.1, 1.1, "N", 3, 0, C.gold); // Grande horloge mur sud
  // Bordure laiton Art Déco sur le rebord de la jardinière centrale (22..24, 3.6..5, z=0.6)
  for (const py of [3.62, 4.98]) core.box(23.0, py, 0.59, 2.04, 0.05, 0.05, C.brass);
  for (const px of [22.02, 23.98]) core.box(px, 4.3, 0.59, 0.05, 1.44, 0.05, C.brass);
  // Repères des 2 sorties d'entrée (9.4, 1.9) et (36.8, 1.9) + interrupteur Zone 4
  for (const [ex, lIdx] of [[9.4, 17], [36.8, 18]] as const) {
    frame(core, decals, ex, 0.62, 2.65, 0.9, 0.32, "N", 0, 3, C.emerald);
    addGlow(4, lIdx, C.exitGlow, C.exitOff, 0.85, () => {
      glow.box(ex, 0.68, 2.88, 0.52, 0.08, 0.08, C.exitGlow, 0, 0.85);
    });
  }
  wallSwitch(core, glow, spans, 19.4, 7.84, 1.35, "S", 4);

  // =================================================================================================
  // 6. COULISSES & COFFRE (y = 28..39.4, Grande zone) — Repère : tuyaux, affichage, zébra, lingots
  // =================================================================================================

  // Tuyaux acier/cuivre & chemin de câbles au plafond sur toute la longueur de la coulisse (y = 28.2..30.8)
  core.cyl(23.0, 28.45, 3.16, 0.045, 0.045, 44.0, 8, C.copper, 0, 0, Math.PI / 2);
  core.cyl(23.0, 28.62, 3.16, 0.032, 0.032, 44.0, 8, C.steel, 0, 0, Math.PI / 2);
  core.box(23.0, 30.55, 3.22, 44.0, 0.22, 0.05, C.steelDark);
  // Colliers de tuyaux tous les 4,5 m
  for (let x = 3; x <= 43; x += 4.5) core.box(x, 28.54, 3.22, 0.08, 0.34, 0.16, C.steelDark);
  // Encadrements métalliques des portes de service
  doorFrameX(core, 7, 8.6, 31, 0, 2.4);
  doorFrameX(core, 22, 24, 31, 0, 2.4);
  doorFrameX(core, 36, 37.6, 31, 0, 2.4);
  // Tableaux d'affichage personnel, bouches d'aération, avertisseurs incendie & plaques COFFRE
  frame(core, decals, 17.5, 30.84, 1.85, 1.35, 0.95, "S", 1, 2, C.steel);
  frame(core, decals, 28.5, 30.84, 1.85, 1.35, 0.95, "S", 1, 2, C.steel);
  frame(core, decals, 25.0, 30.84, 2.0, 0.9, 0.72, "S", 3, 2, C.steelDark); // COFFRE ACCÈS RESTREINT
  for (const vx of [11.0, 20.5, 33.5, 42.0]) {
    frame(core, decals, vx, 28.16, 2.65, 0.65, 0.42, "N", 3, 3, C.steelDark); // Bouches d'aération
    decals.quad(vx + 1.5, 29.5, 0.012, 0.45, 0.45, "U", 3, 3); // Trappes techniques au sol
  }
  // Boîtiers alarme incendie rouges dans la coulisse
  for (const ax of [15.5, 30.5]) core.box(ax, 28.2, 1.42, 0.14, 0.08, 0.18, C.redLed);
  // Interrupteur Zone 5 (Coulisses & Coffre)
  wallSwitch(core, glow, spans, 21.4, 30.84, 1.35, "S", 5);

  // Salle du coffre (y = 31..39.4) : bande zébra en tronçons réguliers devant la grille, renforts acier, lingots
  for (let k = 0; k < 8; k++) decals.quad(18.35 + k * 1.32, 34.45, 0.014, 1.32, 0.48, "U", 2, 3);
  // Renforts blindés au mur nord (y=39.38) autour de la cible (23, 38.6) — mur uniquement, sol dégagé
  for (const px of [19.4, 26.6]) core.box(px, 39.32, 1.7, 0.28, 0.14, 3.3, C.steelDark);
  core.box(23.0, 39.32, 3.15, 7.6, 0.16, 0.24, C.steelDark);
  frame(core, decals, 18.2, 39.35, 2.0, 0.95, 0.8, "S", 3, 2, C.steelDark);
  frame(core, decals, 27.8, 39.35, 2.0, 0.95, 0.8, "S", 3, 2, C.steelDark);

  // Objets sur les étagères des réserves (etagere : 4..9 y=34.6..35.4 z=2 ; 32..35.6 y=35..36 z=1 ; 38..39 y=33..37 z=1)
  // Piles de lingots & coffrets métal sur la table basse est (32..35.6, y=35.5, z=1)
  for (let k = 0; k < 5; k++) core.box(32.5 + k * 0.24, 35.4, 1.05, 0.16, 0.3, 0.09, C.gold);
  for (let k = 0; k < 3; k++) core.box(32.7 + k * 0.24, 35.4, 1.14, 0.16, 0.3, 0.09, C.gold);
  core.box(34.6, 35.5, 1.14, 0.56, 0.4, 0.28, C.steel); // Caisse métallique fermée
  // Classeurs & boîtes d'archives sur l'étagère livraison (38..39, y=33..37, z=1)
  for (let k = 0; k < 6; k++) {
    rich.box(38.5, 33.4 + k * 0.52, 1.16, 0.36, 0.12, 0.32, k % 2 ? C.velvet : C.emerald);
    rich.box(38.5, 33.58 + k * 0.52, 1.14, 0.36, 0.12, 0.28, C.walnutLit);
  }
  // Boîtes d'archives sur le haut de la grande étagère ouest (4..9, y=35, z=2)
  for (const bx of [4.8, 6.2, 7.6, 8.5]) rich.box(bx, 35.0, 2.16, 0.52, 0.42, 0.32, C.cream);

  // =================================================================================================
  // 7. PETITES ANIMATIONS LÉGÈRES (cran haut/moyen uniquement, coupées si réduire les animations)
  // =================================================================================================

  const live = new THREE.Group();

  // A. 4 ventilateurs de plafond Art Déco (2 aile machines, 2 aile bar) — 1 InstancedMesh
  const fanBag = new MeshBag();
  fanBag.cyl(0, 0, 0.18, 0.03, 0.03, 0.36, 6, C.brassDark);
  fanBag.cyl(0, 0, 0, 0.14, 0.12, 0.08, 10, C.brass);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    fanBag.box(Math.cos(a) * 0.54, Math.sin(a) * 0.54, 0, 0.86, 0.18, 0.018, C.walnutLit, a);
  }
  const fanGeo = fanBag.build();
  const fanPos: [number, number, number][] = [[6.2, 14.2, 3.18], [6.2, 22.8, 3.18], [38.2, 14.8, 3.18], [38.2, 22.6, 3.18]];
  const fanMesh = new THREE.InstancedMesh(fanGeo, material, fanPos.length);
  live.add(fanMesh);

  // B. 2 caméras de surveillance à balayage lent (Grande salle & Coffre) — 1 InstancedMesh
  const camBag = new MeshBag();
  camBag.box(0, 0.14, 0, 0.14, 0.32, 0.12, C.steelDark);
  camBag.cyl(0, 0.32, 0, 0.045, 0.055, 0.08, 8, C.steel, 0, Math.PI / 2);
  camBag.ball(0.05, 0.31, 0.03, 0.018, 6, C.redLed, 1.0);
  const camGeo = camBag.build();
  const camPos: { x: number; y: number; z: number; base: number }[] = [
    { x: 12.25, y: 26.8, z: 3.05, base: -0.9 },
    { x: 17.35, y: 31.35, z: 2.95, base: -0.6 },
  ];
  const camMesh = new THREE.InstancedMesh(camGeo, material, camPos.length);
  live.add(camMesh);

  // C. Panneau lumineux de jackpot & moniteur sécurité qui défilent doucement — 1 maillage Canvas
  const scrCanvas = document.createElement("canvas");
  scrCanvas.width = 256;
  scrCanvas.height = 64;
  const scrCtx = scrCanvas.getContext("2d")!;
  const scrTex = new THREE.CanvasTexture(scrCanvas);
  scrTex.colorSpace = THREE.SRGBColorSpace;
  const drawScreen = (step: number): void => {
    scrCtx.fillStyle = "#120c0e";
    scrCtx.fillRect(0, 0, 256, 64);
    scrCtx.strokeStyle = "#d6aa4e";
    scrCtx.lineWidth = 4;
    scrCtx.strokeRect(3, 3, 250, 58);
    scrCtx.textAlign = "center";
    scrCtx.textBaseline = "middle";
    scrCtx.fillStyle = step % 2 ? "#ffd870" : "#f2c258";
    scrCtx.font = "800 26px monospace";
    const msgs = ["JACKPOT  77 420", "SALON  FERMÉ", "CAM 01 · COFFRE", "VEILLE  ACTIF"];
    scrCtx.fillText(msgs[step % msgs.length]!, 128, 34);
    scrTex.needsUpdate = true;
  };
  drawScreen(0);
  const scrDecal = new DecalBag();
  scrDecal.quad(6.1, 27.81, 2.75, 2.2, 0.48, "S", 0, 0);
  // Remappe les UV sur toute la texture 256×64
  const scrGeo = scrDecal.build();
  scrGeo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), 2));
  const scrMat = new THREE.MeshBasicMaterial({ map: scrTex });
  const scrMesh = new THREE.Mesh(scrGeo, scrMat);
  live.add(scrMesh);

  // D. Légères volutes de vapeur au-dessus de la machine à expresso du bar — 1 InstancedMesh (4 boules)
  const steamGeo = new THREE.SphereGeometry(0.055, 6, 5);
  const steamMat = new THREE.MeshBasicMaterial({ color: 0xf4ead8, transparent: true, opacity: 0.24, depthWrite: false });
  const steamMesh = new THREE.InstancedMesh(steamGeo, steamMat, 4);
  live.add(steamMesh);

  // Assemblage final des 4 maillages statiques
  const coreGeo = core.build();
  const coreMesh = new THREE.Mesh(coreGeo, material);
  coreMesh.receiveShadow = true;

  const richGeo = rich.build();
  const richMesh = new THREE.Mesh(richGeo, material);
  richMesh.receiveShadow = true;

  const glowGeo = glow.build();
  const glowMesh = new THREE.Mesh(glowGeo, material);

  const atlasTex = makeCasinoAtlas();
  const decalGeo = decals.build();
  const decalMat = new THREE.MeshLambertMaterial({ map: atlasTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const decalMesh = new THREE.Mesh(decalGeo, decalMat);
  decalMesh.receiveShadow = true;

  const group = new THREE.Group();
  group.name = "details-casino";
  group.add(coreMesh, decalMesh, glowMesh, richMesh, live);

  // Pose initiale des instances animées (pour que le premier rendu soit juste même sans update)
  let elapsed = 0;
  let lastStep = 0;
  let isLow = false;

  const poseLive = (t: number): void => {
    for (let i = 0; i < fanPos.length; i++) {
      const [fx, fy, fz] = fanPos[i]!;
      vTmp.set(...tx(fx, fy, fz));
      qTmp.setFromAxisAngle(UP, t * 1.15 + i * 0.9);
      sTmp.setScalar(1);
      fanMesh.setMatrixAt(i, mTmp.compose(vTmp, qTmp, sTmp));
    }
    fanMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < camPos.length; i++) {
      const c = camPos[i]!;
      vTmp.set(...tx(c.x, c.y, c.z));
      qTmp.setFromAxisAngle(UP, c.base + Math.sin(t * 0.45 + i * 2.1) * 0.55);
      sTmp.setScalar(1);
      camMesh.setMatrixAt(i, mTmp.compose(vTmp, qTmp, sTmp));
    }
    camMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < 4; i++) {
      const p = (t * 0.45 + i * 0.25) % 1;
      vTmp.set(...tx(42.85 + Math.sin(p * 6 + i) * 0.05, 14.2 + Math.cos(p * 5 + i) * 0.04, 1.7 + p * 0.55));
      qTmp.identity();
      const sc = 0.6 + p * 1.1;
      sTmp.set(sc, sc * 0.8, sc);
      steamMesh.setMatrixAt(i, mTmp.compose(vTmp, qTmp, sTmp));
    }
    steamMesh.instanceMatrix.needsUpdate = true;
  };
  poseLive(0);

  const applySpan = (span: GlowSpan, on: boolean): void => {
    const gAttr = glowGeo.attributes.glow as THREE.BufferAttribute;
    const cAttr = glowGeo.attributes.color as THREE.BufferAttribute;
    cTmp.setHex(on ? span.litColor : span.offColor);
    const gv = on ? span.litGlow : 0;
    for (let i = span.start; i < span.start + span.count; i++) {
      gAttr.setX(i, gv);
      cAttr.setXYZ(i, cTmp.r, cTmp.g, cTmp.b);
    }
    gAttr.needsUpdate = true;
    cAttr.needsUpdate = true;
  };

  return {
    group,
    setLow(low: boolean): void {
      isLow = low;
      richMesh.visible = !low;
      live.visible = !low && !gentle();
    },
    setZoneLit(zone: number, on: boolean): void {
      for (const s of spans) if (s.zone === zone) applySpan(s, on);
    },
    setLampLit(index: number, on: boolean): void {
      for (const s of spans) if (s.lamp === index) applySpan(s, on);
    },
    update(sec: number): void {
      if (isLow || gentle()) {
        live.visible = false;
        return;
      }
      live.visible = true;
      elapsed += sec;
      poseLive(elapsed);
      const step = Math.floor(elapsed / 3.5);
      if (step !== lastStep) {
        lastStep = step;
        drawScreen(step);
      }
    },
    dispose(): void {
      coreGeo.dispose();
      richGeo.dispose();
      glowGeo.dispose();
      decalGeo.dispose();
      decalMat.dispose();
      atlasTex.dispose();
      fanGeo.dispose();
      fanMesh.dispose();
      camGeo.dispose();
      camMesh.dispose();
      scrGeo.dispose();
      scrMat.dispose();
      scrTex.dispose();
      steamGeo.dispose();
      steamMat.dispose();
      steamMesh.dispose();
    },
  };
}
