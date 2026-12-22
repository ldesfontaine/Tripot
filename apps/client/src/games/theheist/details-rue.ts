import * as THREE from "three";
import { gentle } from "../common/prefs.js";
import type { MapDetails } from "./details-casino.js";

/*
 * Habillage de la rue marchande : détails sans collision, repères uniques par boutique et par zone,
 * luminaires et guirlandes commutables (par lampe ou par zone 0..5), boîtiers d'interrupteurs,
 * conduits vers le disjoncteur (9,6 ; 23,02) et animations très légères (coupées au cran bas et
 * si réduire les animations). Repère des maps : x est, y nord, z haut ; Three.js : (x, z, -y).
 */

const tx = (x: number, y: number, z: number): [number, number, number] => [x, z, -y];

const cTmp = new THREE.Color();
const mTmp = new THREE.Matrix4();
const vTmp = new THREE.Vector3();
const qTmp = new THREE.Quaternion();
const sTmp = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

class MeshBag {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  glow: number[] = [];
  tint: number[] = [];

  box(x: number, y: number, z: number, dx: number, dy: number, dz: number, color: number, yaw = 0, glow = 0): void {
    const g = new THREE.BoxGeometry(dx, dz, dy);
    this.add(g, x, y, z, color, yaw, glow);
    g.dispose();
  }

  cyl(x: number, y: number, z: number, rBot: number, rTop: number, h: number, seg: number, color: number, glow = 0, rx = 0, rz = 0): void {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    if (rx) g.rotateX(rx);
    if (rz) g.rotateZ(rz);
    this.add(g, x, y, z, color, 0, glow);
    g.dispose();
  }

  ball(x: number, y: number, z: number, r: number, seg: number, color: number, glow = 0): void {
    const g = new THREE.SphereGeometry(r, seg, Math.max(4, Math.ceil(seg * 0.6)));
    this.add(g, x, y, z, color, 0, glow);
    g.dispose();
  }

  /** Câble ou guirlande entre deux points (repère map) avec flèche verticale `sag`. */
  cable(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, sag: number, segs: number, r: number, color: number): void {
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const ax = x0 + (x1 - x0) * t0;
      const ay = y0 + (y1 - y0) * t0;
      const az = z0 + (z1 - z0) * t0 - Math.sin(t0 * Math.PI) * sag;
      const bx = x0 + (x1 - x0) * t1;
      const by = y0 + (y1 - y0) * t1;
      const bz = z0 + (z1 - z0) * t1 - Math.sin(t1 * Math.PI) * sag;
      const dx = bx - ax;
      const dy = by - ay;
      const dz = bz - az;
      const len = Math.hypot(dx, dy, dz);
      const g = new THREE.BoxGeometry(len, r * 2, r * 2);
      const p0 = new THREE.Vector3(...tx(ax, ay, az));
      const p1 = new THREE.Vector3(...tx(bx, by, bz));
      const dir = new THREE.Vector3().subVectors(p1, p0).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(AXIS_X, dir);
      g.applyQuaternion(q);
      this.add(g, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, color, 0, 0);
      g.dispose();
    }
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

interface GlowSpan {
  start: number;
  count: number;
  zone: number;
  lamp: number;
  litColor: number;
  offColor: number;
  litGlow: number;
}

class DecalBag {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];

  quad(x: number, y: number, z: number, w: number, h: number, face: "N" | "S" | "E" | "W" | "U", col: number, row: number, rotU = 0): void {
    const hw = w / 2;
    const hh = h / 2;
    let pts: [number, number, number][];
    let n: [number, number, number];
    if (face === "N") {
      pts = [tx(x + hw, y, z - hh), tx(x - hw, y, z - hh), tx(x - hw, y, z + hh), tx(x + hw, y, z + hh)];
      n = [0, 0, -1];
    } else if (face === "S") {
      pts = [tx(x - hw, y, z - hh), tx(x + hw, y, z - hh), tx(x + hw, y, z + hh), tx(x - hw, y, z + hh)];
      n = [0, 0, 1];
    } else if (face === "E") {
      pts = [tx(x, y - hw, z - hh), tx(x, y + hw, z - hh), tx(x, y + hw, z + hh), tx(x, y - hw, z + hh)];
      n = [1, 0, 0];
    } else if (face === "W") {
      pts = [tx(x, y + hw, z - hh), tx(x, y - hw, z - hh), tx(x, y - hw, z + hh), tx(x, y + hw, z + hh)];
      n = [-1, 0, 0];
    } else {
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

/** Atlas 1024×1024 (4×4 tuiles) d'affiches de quartier, plaques de rue, ardoises, grilles et marquages. */
function makeRueAtlas(): THREE.CanvasTexture {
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

  // (0,0) Plaque de rue émaillée bleue
  tile(0, 0, (ox, oy) => {
    g.fillStyle = "#183b6e";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#f2f4f7";
    g.lineWidth = 8;
    g.strokeRect(ox + 14, oy + 14, S - 28, S - 28);
    g.fillStyle = "#f2f4f7";
    g.font = "800 30px sans-serif";
    g.fillText("RUE DES", ox + 128, oy + 96);
    g.font = "900 34px sans-serif";
    g.fillText("ARCADES", ox + 128, oy + 150);
  });

  // (1,0) Affiche Bijouterie (diamant & montres)
  tile(1, 0, (ox, oy) => {
    g.fillStyle = "#172638";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#d9b056";
    g.lineWidth = 6;
    g.strokeRect(ox + 12, oy + 12, S - 24, S - 24);
    g.strokeStyle = "#f0d48a";
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(ox + 128, oy + 62);
    g.lineTo(ox + 178, oy + 106);
    g.lineTo(ox + 128, oy + 176);
    g.lineTo(ox + 78, oy + 106);
    g.closePath();
    g.stroke();
    g.fillStyle = "#f5e6be";
    g.font = "800 26px sans-serif";
    g.fillText("JOAILLERIE", ox + 128, oy + 212);
  });

  // (2,0) Affiche Disquaire (vinyle + concert)
  tile(2, 0, (ox, oy) => {
    g.fillStyle = "#c95b38";
    g.fillRect(ox, oy, S, S);
    g.fillStyle = "#1e2024";
    g.beginPath();
    g.arc(ox + 128, oy + 114, 72, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#e8b44c";
    g.beginPath();
    g.arc(ox + 128, oy + 114, 24, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#1e2024";
    g.beginPath();
    g.arc(ox + 128, oy + 114, 5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#f7ead4";
    g.font = "900 28px sans-serif";
    g.fillText("VINYLES 33T", ox + 128, oy + 216);
  });

  // (3,0) Ardoise du Bar (Café · Tapas)
  tile(3, 0, (ox, oy) => {
    g.fillStyle = "#23282d";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#8a5f3c";
    g.lineWidth = 14;
    g.strokeRect(ox + 7, oy + 7, S - 14, S - 14);
    g.fillStyle = "#f2ebd9";
    g.font = "800 28px sans-serif";
    g.fillText("LE COMPTOIR", ox + 128, oy + 52);
    g.font = "600 20px sans-serif";
    const items = ["EXPRESSO   2 €", "PRESSION   5 €", "PLANCHE   11 €", "TERRASSE  ↑"];
    items.forEach((it, i) => g.fillText(it, ox + 128, oy + 102 + i * 32));
  });

  // (0,1) Affiche Brocante / Occasion
  tile(0, 1, (ox, oy) => {
    g.fillStyle = "#e6d8bd";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#5c422c";
    g.lineWidth = 8;
    g.strokeRect(ox + 12, oy + 12, S - 24, S - 24);
    g.fillStyle = "#3a291b";
    g.font = "900 30px sans-serif";
    g.fillText("BROCANTE", ox + 128, oy + 78);
    g.font = "700 20px sans-serif";
    g.fillText("LIVRES · OBJETS", ox + 128, oy + 132);
    g.fillText("ACHAT · VENTE", ox + 128, oy + 174);
  });

  // (1,1) Affiche Galerie / Exposition
  tile(1, 1, (ox, oy) => {
    g.fillStyle = "#efe8d8";
    g.fillRect(ox, oy, S, S);
    g.fillStyle = "#2d5a78";
    g.fillRect(ox + 26, oy + 26, 102, 118);
    g.fillStyle = "#d98e3b";
    g.beginPath();
    g.arc(ox + 162, oy + 102, 50, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#23272c";
    g.font = "800 24px sans-serif";
    g.fillText("GALERIE", ox + 128, oy + 194);
    g.font = "600 18px sans-serif";
    g.fillText("ENTRÉE LIBRE", ox + 128, oy + 224);
  });

  // (2,1) Cadran d'horloge murale (Galerie / Bijoux)
  tile(2, 1, (ox, oy) => {
    g.fillStyle = "#2b2e33";
    g.fillRect(ox, oy, S, S);
    g.fillStyle = "#f2ebd8";
    g.beginPath();
    g.arc(ox + 128, oy + 128, 110, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#3b424a";
    g.lineWidth = 10;
    g.stroke();
    g.fillStyle = "#22252a";
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      g.fillRect(ox + 125 + Math.cos(a) * 86, oy + 125 + Math.sin(a) * 86, 6, 6);
    }
    g.strokeStyle = "#1d2024";
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(ox + 128, oy + 128);
    g.lineTo(ox + 102, oy + 76);
    g.stroke();
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(ox + 128, oy + 128);
    g.lineTo(ox + 186, oy + 96);
    g.stroke();
  });

  // (3,1) Affiches collées de ruelle (concert / quartier)
  tile(3, 1, (ox, oy) => {
    g.fillStyle = "#48423c";
    g.fillRect(ox, oy, S, S);
    g.fillStyle = "#e8c456";
    g.fillRect(ox + 14, oy + 18, 112, 140);
    g.fillStyle = "#242220";
    g.font = "900 22px sans-serif";
    g.fillText("LIVE", ox + 70, oy + 62);
    g.fillText("22H", ox + 70, oy + 104);
    g.fillStyle = "#d95b43";
    g.fillRect(ox + 132, oy + 44, 108, 152);
    g.fillStyle = "#f5efe2";
    g.fillText("CINÉ", ox + 186, oy + 104);
    g.fillText("NUIT", ox + 186, oy + 142);
    g.fillStyle = "#dce6eb";
    g.fillRect(ox + 26, oy + 168, 134, 70);
    g.fillStyle = "#2a343d";
    g.font = "700 16px sans-serif";
    g.fillText("MARCHÉ SAMEDI", ox + 93, oy + 204);
  });

  // (0,2) Panneau électrique HAUTE TENSION (près du disjoncteur 9.6, 23.02)
  tile(0, 2, (ox, oy) => {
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
    g.lineTo(ox + 112, oy + 204);
    g.lineTo(ox + 166, oy + 114);
    g.lineTo(ox + 130, oy + 114);
    g.closePath();
    g.fill();
    g.font = "900 22px sans-serif";
    g.fillText("SECTEUR", ox + 128, oy + 226);
  });

  // (1,2) Plaque SORTIE verte
  tile(1, 2, (ox, oy) => {
    g.fillStyle = "#174d35";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#e2f5e6";
    g.lineWidth = 8;
    g.strokeRect(ox + 12, oy + 12, S - 24, S - 24);
    g.fillStyle = "#e8fff0";
    g.font = "900 44px sans-serif";
    g.fillText("SORTIE", ox + 128, oy + 128);
  });

  // (2,2) Panneau PARKING / LIVRAISON
  tile(2, 2, (ox, oy) => {
    g.fillStyle = "#224a78";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#f2f4f7";
    g.lineWidth = 8;
    g.strokeRect(ox + 12, oy + 12, S - 24, S - 24);
    g.fillStyle = "#f2f4f7";
    g.font = "900 84px sans-serif";
    g.fillText("P", ox + 128, oy + 104);
    g.font = "800 24px sans-serif";
    g.fillText("LIVRAISON", ox + 128, oy + 194);
  });

  // (3,2) Plaque d'égout / grille fonte au sol
  tile(3, 2, (ox, oy) => {
    g.fillStyle = "#3f4348";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#222528";
    g.lineWidth = 10;
    g.strokeRect(ox + 10, oy + 10, S - 20, S - 20);
    g.fillStyle = "#1a1c1f";
    for (let x = 28; x < S - 24; x += 26) g.fillRect(ox + x, oy + 26, 13, S - 52);
  });

  // (0,3) Paillasson d'entrée de boutique
  tile(0, 3, (ox, oy) => {
    g.fillStyle = "#6c5338";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#3e2e1e";
    g.lineWidth = 16;
    g.strokeRect(ox + 8, oy + 8, S - 16, S - 16);
    g.fillStyle = "#3e2e1e";
    g.font = "800 32px sans-serif";
    g.fillText("BIENVENUE", ox + 128, oy + 128);
  });

  // (1,3) Zébra jaune/noir (quai de livraison / cour)
  tile(1, 3, (ox, oy) => {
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

  // (2,3) Journaux / prospectus au sol
  tile(2, 3, (ox, oy) => {
    g.fillStyle = "#7f7970";
    g.fillRect(ox, oy, S, S);
    g.save();
    g.translate(ox + 92, oy + 112);
    g.rotate(-0.22);
    g.fillStyle = "#eae2d0";
    g.fillRect(-52, -68, 104, 136);
    g.fillStyle = "#3a3d42";
    g.fillRect(-40, -54, 80, 14);
    for (let y = -28; y < 50; y += 16) g.fillRect(-40, y, 80, 6);
    g.restore();
    g.save();
    g.translate(ox + 176, oy + 152);
    g.rotate(0.32);
    g.fillStyle = "#e0d4be";
    g.fillRect(-42, -52, 84, 104);
    g.fillStyle = "#a83c32";
    g.fillRect(-32, -40, 64, 18);
    g.restore();
  });

  // (3,3) Bouche d'aération murale
  tile(3, 3, (ox, oy) => {
    g.fillStyle = "#525860";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#2b2f35";
    g.lineWidth = 8;
    g.strokeRect(ox + 8, oy + 8, S - 16, S - 16);
    g.fillStyle = "#1a1d21";
    for (let ly = 26; ly < S - 22; ly += 22) g.fillRect(ox + 22, oy + ly, S - 44, 11);
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const C = {
  iron: 0x2c3138,
  zinc: 0x707880,
  zincDark: 0x4c535b,
  copper: 0x9b5a36,
  brass: 0xc89b3c,
  wood: 0x6b472d,
  woodDark: 0x422a1a,
  cream: 0xe8ddc8,
  terracotta: 0xa8553b,
  navy: 0x223b5a,
  green: 0x3b6e4c,
  red: 0xb8382c,
  yellow: 0xdeb03a,
  paper: 0xf0e7d4,
  vinyl: 0x1a1c20,
  glass: 0xb8d4de,
  warmBulb: 0xffe0a0,
  offBulb: 0x524c44,
  exitGlow: 0x9ce8b4,
  exitOff: 0x2e4536,
  redLed: 0xe83b2e,
} as const;

function frame(b: MeshBag, d: DecalBag, x: number, y: number, z: number, w: number, h: number, face: "N" | "S" | "E" | "W", col: number, row: number, trim: number = C.iron): void {
  const off = 0.032;
  const dx = face === "E" ? off : face === "W" ? -off : 0;
  const dy = face === "N" ? off : face === "S" ? -off : 0;
  const flatX = face === "E" || face === "W";
  b.box(x + dx * 0.45, y + dy * 0.45, z, flatX ? 0.03 : w + 0.08, flatX ? w + 0.08 : 0.03, h + 0.08, trim);
  d.quad(x + dx, y + dy, z, w, h, face, col, row);
}

function wallSwitch(core: MeshBag, glow: MeshBag, spans: GlowSpan[], x: number, y: number, z: number, face: "N" | "S" | "E" | "W", zone: number): void {
  const nx = face === "E" ? 1 : face === "W" ? -1 : 0;
  const ny = face === "N" ? 1 : face === "S" ? -1 : 0;
  const flatX = nx !== 0;
  core.box(x + nx * 0.015, y + ny * 0.015, z, flatX ? 0.03 : 0.14, flatX ? 0.14 : 0.03, 0.2, C.zincDark);
  core.box(x + nx * 0.032, y + ny * 0.032, z - 0.01, flatX ? 0.025 : 0.04, flatX ? 0.04 : 0.025, 0.065, C.cream);
  const start = glow.vertexCount();
  glow.box(x + nx * 0.032, y + ny * 0.032, z + 0.06, flatX ? 0.015 : 0.045, flatX ? 0.045 : 0.015, 0.025, C.exitGlow, 0, 0.9);
  spans.push({ start, count: glow.vertexCount() - start, zone, lamp: -1, litColor: C.exitGlow, offColor: C.redLed, litGlow: 0.9 });
}

/** Ajoute un vélo fin posé à plat contre un mur (clairement distinct du scooter déguisement). */
function wallBike(b: MeshBag, x: number, y: number, color: number): void {
  // Deux roues fines parallèles au mur sud (en X, très peu profondes en Y)
  for (const dx of [-0.52, 0.52]) {
    b.cyl(x + dx, y, 0.32, 0.31, 0.31, 0.04, 12, C.iron, 0, Math.PI / 2);
    b.cyl(x + dx, y, 0.32, 0.24, 0.24, 0.05, 10, C.zinc, 0, Math.PI / 2);
  }
  // Cadre fin triangulaire, guidon et selle
  b.box(x, y, 0.62, 0.88, 0.03, 0.035, color);
  b.box(x - 0.22, y, 0.46, 0.035, 0.03, 0.42, color);
  b.box(x + 0.36, y, 0.56, 0.035, 0.03, 0.52, color);
  b.box(x + 0.38, y, 0.84, 0.05, 0.34, 0.03, C.iron); // Guidon
  b.box(x - 0.24, y, 0.72, 0.18, 0.09, 0.04, C.woodDark); // Selle
}

/** Construit tout l'habillage de la rue marchande. */
export function buildRueDetails(material: THREE.Material): MapDetails {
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
  // 1. GRANDE RUE (y = 4..13) — Repère : guirlandes traversantes, plaques émaillées, gouttières, vélos
  // =================================================================================================

  // Guirlandes chaudes traversant la rue (ne touchent pas x=26 petite zone)
  for (const [gx, lIdx] of [[12.6, 0], [23.8, 1], [35.4, 3]] as const) {
    core.cable(gx, 4.02, 4.55, gx, 13.0, 3.25, 0.45, 7, 0.014, C.iron);
    addGlow(0, lIdx, C.warmBulb, C.offBulb, 0.85, () => {
      for (let k = 1; k <= 5; k++) {
        const t = k / 6;
        const py = 4.02 + (13.0 - 4.02) * t;
        const pz = 4.55 + (3.25 - 4.55) * t - Math.sin(t * Math.PI) * 0.45 - 0.08;
        glow.ball(gx, py, pz, 0.055, 6, C.warmBulb, 0.85);
      }
    });
  }

  // Descentes de gouttières en zinc le long des façades sud et des boutiques
  for (const dx of [0.68, 13.9, 34.1, 47.32]) {
    core.cyl(dx, 4.08, 3.25, 0.045, 0.045, 6.5, 8, C.zinc);
    for (const bz of [1.2, 3.4, 5.6]) core.box(dx, 4.06, bz, 0.12, 0.1, 0.05, C.zincDark);
  }
  for (const bx of [3.08, 11.92, 14.58, 22.92, 25.58, 33.92, 36.08, 44.92]) {
    core.cyl(bx, 12.94, 1.6, 0.036, 0.036, 3.2, 6, C.zinc);
  }

  // Plaques de rue bleues RUE DES ARCADES aux entrées et angles
  frame(core, decals, 1.8, 4.02, 3.1, 0.72, 0.42, "N", 0, 0, C.cream);
  frame(core, decals, 46.2, 4.02, 3.1, 0.72, 0.42, "N", 0, 0, C.cream);
  frame(core, decals, 12.4, 4.02, 2.8, 0.72, 0.42, "N", 0, 0, C.cream);

  // Grilles d'évacuation d'eau & plaques fonte dans le caniveau + papiers au sol
  for (const gx of [6.5, 16.5, 22.2, 31.8, 41.5]) {
    decals.quad(gx, 5.25, 0.015, 0.48, 0.36, "U", 3, 2);
    decals.quad(gx + 2.5, 11.35, 0.015, 0.48, 0.36, "U", 3, 2);
  }
  for (const [px, py, rot] of [[8.2, 11.9, 0.3], [19.4, 4.7, -0.5], [32.6, 11.8, 0.7], [40.2, 4.8, -0.2]] as const) {
    decals.quad(px, py, 0.016, 0.42, 0.42, "U", 2, 3, rot);
  }

  // Râtelier + 2 vélos fins contre le mur sud (x=12.2, y=4.22) & boîtes aux lettres
  core.box(12.2, 4.22, 0.04, 2.6, 0.24, 0.04, C.iron);
  wallBike(core, 11.5, 4.22, C.terracotta);
  wallBike(rich, 13.0, 4.22, C.navy);
  // Boîte aux lettres jaune de rue fixée au mur sud près de l'hôtel (x=4.6, y=4.14)
  core.box(4.6, 4.14, 1.35, 0.36, 0.24, 0.48, C.yellow);
  core.box(4.6, 4.27, 1.48, 0.26, 0.02, 0.04, C.iron);

  // Affiches sur les deux kiosques (x=10.3 et 36.9) et paillassons devant les portes de boutiques
  for (const [kx, dx] of [[10.3, 1.33], [36.9, 1.33]] as const) {
    frame(core, decals, kx - dx, 8.5, 0.5, 0.75, 0.65, "W", 3, 1, C.iron);
    frame(core, decals, kx + dx, 8.5, 0.5, 0.75, 0.65, "E", 1, 1, C.iron);
  }
  for (const [mx, my] of [[10.3, 12.6], [16.2, 12.6], [32.3, 12.6], [37.7, 12.6]] as const) {
    decals.quad(mx, my, 0.015, 1.3, 0.62, "U", 0, 3);
  }

  // Jardinières suspendues aux fenêtres hautes de la façade sud (z=4.65, zéro confusion avec plante au sol)
  for (const wx of [4.35, 9.85, 18.15, 23.65, 29.15, 38.15, 43.65]) {
    rich.box(wx, 4.14, 4.66, 0.92, 0.22, 0.16, C.terracotta);
    rich.box(wx, 4.15, 4.78, 0.84, 0.18, 0.12, C.green);
  }

  // Boîtier interrupteur Zone 0 (Grande rue, bord galerie ouest)
  wallSwitch(core, glow, spans, 13.4, 4.02, 1.35, "N", 0);

  // =================================================================================================
  // 2. GALERIE SUD (x = 14..34, y = 1.8..4) — Repère : Horloge, affiches d'expo & sorties galerie
  // =================================================================================================

  // Moulures hautes sur les piliers de la galerie (x = 15..33, y = 3.7)
  for (let x = 15; x <= 33; x += 4.5) {
    core.box(x, 3.7, 3.18, 0.6, 0.6, 0.14, C.cream);
    core.box(x, 3.7, 0.12, 0.58, 0.58, 0.22, C.zincDark);
  }
  // Affiches d'exposition et horloge sur le mur du fond de la galerie (y = 1.82)
  frame(core, decals, 17.5, 1.82, 1.95, 1.15, 1.35, "N", 1, 1, C.iron);
  frame(core, decals, 20.8, 1.82, 1.95, 1.15, 1.35, "N", 0, 1, C.iron);
  frame(core, decals, 27.6, 1.82, 1.95, 1.15, 1.35, "N", 1, 1, C.iron);
  frame(core, decals, 22.2, 1.82, 2.45, 0.72, 0.72, "N", 2, 1, C.brass); // Horloge galerie (écartée de la sortie 24,2)
  // Repères des deux sorties sous galerie (24.2, 3) et (31.4, 2.8) — plaques hautes, sol libre sur 1,5 m
  for (const [ex, lIdx] of [[24.2, 7], [31.4, 8]] as const) {
    frame(core, decals, ex, 1.82, 2.72, 0.88, 0.3, "N", 1, 2, C.green);
    addGlow(1, lIdx, C.exitGlow, C.exitOff, 0.85, () => {
      glow.box(ex, 1.88, 2.94, 0.52, 0.08, 0.08, C.exitGlow, 0, 0.85);
    });
  }
  wallSwitch(core, glow, spans, 15.0, 1.82, 1.35, "N", 1);

  // =================================================================================================
  // 3. LES QUATRE BOUTIQUES (y = 13..23) — Chaque boutique raconte son métier
  // =================================================================================================

  // --- Boutique 1 : BIJOUX (x = 3..12, cible collier en (7.4, 20.8) dégagée sur 1,5 m) ---
  // Comptoir (5.6..8.6, y=17..17.7, z=1.1) : présentoirs velours, écrins, balance laiton, lampe d'horloger
  core.box(6.2, 17.35, 1.14, 0.65, 0.42, 0.06, C.navy); // Plateau velours bagues
  for (let k = 0; k < 4; k++) core.box(5.98 + k * 0.14, 17.35, 1.19, 0.07, 0.07, 0.05, C.red);
  core.cyl(7.2, 17.35, 1.24, 0.08, 0.05, 0.28, 8, C.navy); // Buste présentoir collier
  core.cyl(7.2, 17.35, 1.3, 0.068, 0.068, 0.025, 8, C.brass);
  core.cyl(8.15, 17.35, 1.24, 0.05, 0.04, 0.28, 8, C.brass); // Lampe loupe laiton
  core.cyl(8.15, 17.35, 1.4, 0.12, 0.06, 0.12, 8, C.green);
  addGlow(2, 10, C.warmBulb, C.offBulb, 0.8, () => {
    glow.ball(8.15, 17.35, 1.35, 0.045, 6, C.warmBulb, 0.8);
  });
  frame(core, decals, 3.32, 17.8, 1.95, 1.15, 1.35, "E", 1, 0, C.brass);
  frame(core, decals, 9.9, 22.68, 1.95, 1.15, 1.35, "S", 1, 0, C.brass);
  frame(core, decals, 11.68, 20.6, 2.0, 0.72, 0.72, "W", 2, 1, C.brass); // Horloge bijouterie
  decals.quad(7.1, 15.6, 0.014, 2.6, 1.2, "U", 0, 3);
  wallSwitch(core, glow, spans, 11.6, 13.32, 1.35, "N", 2);

  // --- Boutique 2 : DISQUES (x = 14.5..23) ---
  // Comptoir (17.1..20.1, y=17..17.7, z=1.1) : platines vinyles, table de mixage, bacs à disques
  for (const px of [17.7, 18.6]) {
    core.box(px, 17.35, 1.14, 0.44, 0.36, 0.08, C.iron);
    core.cyl(px - 0.04, 17.35, 1.19, 0.14, 0.14, 0.015, 12, C.vinyl);
    core.cyl(px - 0.04, 17.35, 1.2, 0.045, 0.045, 0.018, 8, C.terracotta);
  }
  core.box(19.55, 17.35, 1.2, 0.52, 0.34, 0.2, C.wood); // Bac à vinyles
  for (let k = 0; k < 5; k++) rich.box(19.36 + k * 0.09, 17.35, 1.28, 0.02, 0.3, 0.28, [C.yellow, C.terracotta, C.navy, C.cream, C.green][k]!);
  // Disques d'or et posters rock sur les murs de briques nus
  frame(core, decals, 22.68, 16.5, 1.95, 1.2, 1.2, "W", 2, 0, C.iron);
  frame(core, decals, 22.68, 19.8, 1.95, 1.2, 1.2, "W", 3, 1, C.iron);
  frame(core, decals, 17.4, 22.68, 1.95, 1.25, 1.2, "S", 2, 0, C.iron);
  // 3 disques d'or encadrés alignés au mur est
  for (let k = 0; k < 3; k++) {
    rich.box(22.66, 18.15 + (k - 1) * 0.55, 2.55, 0.03, 0.42, 0.42, C.iron);
    rich.cyl(22.64, 18.15 + (k - 1) * 0.55, 2.55, 0.14, 0.14, 0.02, 10, C.brass, 0, 0, Math.PI / 2);
  }

  // --- Boutique 3 : BAR (x = 25.5..34) ---
  // Comptoir (28.1..31.1, y=17..17.7, z=1.1) : machine à expresso cuivre, tireuse, cloche, bouteilles & tasses
  core.box(28.7, 17.35, 1.3, 0.48, 0.38, 0.4, C.copper); // Machine à expresso
  core.cyl(29.65, 17.35, 1.32, 0.045, 0.04, 0.4, 8, C.brass); // Tireuse pression
  core.cyl(30.45, 17.35, 1.22, 0.14, 0.1, 0.22, 10, C.glass); // Cloche à pâtisseries
  for (let k = 0; k < 4; k++) rich.cyl(29.1 + k * 0.12, 17.52, 1.22, 0.03, 0.02, 0.24, 6, k % 2 ? C.green : C.terracotta);
  for (const cx of [28.35, 29.2, 30.1]) rich.cyl(cx, 17.16, 1.14, 0.032, 0.036, 0.07, 8, C.paper); // Tasses café
  frame(core, decals, 25.82, 18.0, 1.95, 1.35, 1.25, "E", 3, 0, C.wood); // Ardoise LE COMPTOIR
  frame(core, decals, 30.6, 22.68, 1.95, 1.15, 1.25, "S", 3, 1, C.wood);
  wallSwitch(core, glow, spans, 33.6, 13.32, 1.35, "N", 3);

  // --- Boutique 4 : OCCASION / BROCANTE (x = 36..45) ---
  // Comptoir (38.6..41.6, y=17..17.7, z=1.1) : machine à écrire, piles de livres, vieille radio, lampe
  core.box(39.2, 17.35, 1.2, 0.38, 0.34, 0.18, C.iron); // Machine à écrire
  core.box(40.15, 17.35, 1.22, 0.42, 0.24, 0.24, C.wood); // Radio rétro
  for (let k = 0; k < 4; k++) rich.box(41.05, 17.35, 1.12 + k * 0.05, 0.26, 0.2, 0.045, [C.red, C.navy, C.green, C.terracotta][k]!, (k - 1.5) * 0.12);
  frame(core, decals, 44.68, 18.2, 1.95, 1.25, 1.3, "W", 0, 1, C.wood); // Affiche BROCANTE
  frame(core, decals, 38.6, 22.68, 1.95, 1.15, 1.2, "S", 2, 1, C.wood);

  // =================================================================================================
  // 4. TERRASSE SUR LE TOIT (x = 25.5..34, y = 13..23, z = 3.4) — Repère : antenne, bloc clim & guirlande
  // =================================================================================================

  // Antenne TV + balise rouge sur le toit de l'édicule (28..30.4, 18.5..20.6, z=5.4)
  core.cyl(29.8, 20.1, 6.25, 0.028, 0.022, 1.7, 6, C.zinc);
  for (const [az, aw] of [[6.55, 0.9], [6.85, 0.65]] as const) core.box(29.8, 20.1, az, aw, 0.03, 0.03, C.zinc);
  addGlow(3, 16, C.redLed, C.offBulb, 1.0, () => {
    glow.ball(29.8, 20.1, 7.12, 0.055, 6, C.redLed, 1.0);
  });
  // Unité de climatisation fixée au mur sud de l'édicule (y=18.3, z=4.1) — ventilateur animé posé dessus
  core.box(29.2, 18.32, 4.05, 0.72, 0.34, 0.56, C.zinc);
  // Guirlande lumineuse au-dessus de la terrasse (entre édicule et garde-corps sud, z=4.45)
  core.cable(25.6, 13.1, 4.35, 33.9, 13.1, 4.35, 0.25, 6, 0.012, C.iron);
  addGlow(3, 16, C.warmBulb, C.offBulb, 0.85, () => {
    for (let k = 1; k <= 5; k++) {
      const t = k / 6;
      glow.ball(25.6 + (33.9 - 25.6) * t, 13.1, 4.35 - Math.sin(t * Math.PI) * 0.25 - 0.07, 0.05, 6, C.warmBulb, 0.85);
    }
  });
  // Caillebotis bois plat & jardinière fine le long du garde-corps ouest de la terrasse
  rich.box(27.2, 15.6, 3.415, 2.2, 1.6, 0.025, C.wood);
  rich.box(25.72, 17.5, 3.58, 0.24, 3.4, 0.28, C.terracotta);
  rich.box(25.72, 17.5, 3.76, 0.2, 3.2, 0.14, C.green);

  // =================================================================================================
  // 5. RUELLE ARRIÈRE (y = 23..27.65) — Repère : conduits vers le disjoncteur (9.6, 23.02) & affiches
  // =================================================================================================

  // Conduits électriques guidant l'œil vers le disjoncteur (9.6, 23.02, z=1..1.9) — sol libre sur 1,5 m
  for (const dx of [-0.14, 0, 0.14]) core.cyl(9.6 + dx, 23.05, 2.58, 0.02, 0.02, 1.24, 6, C.zincDark);
  core.box(9.6, 23.06, 2.02, 0.58, 0.1, 0.08, C.zincDark); // Boîte de jonction au-dessus du disjoncteur
  core.cyl(12.2, 23.06, 3.06, 0.032, 0.032, 16.0, 6, C.zincDark, 0, 0, Math.PI / 2); // Tronc conduit horizontal
  frame(core, decals, 8.85, 23.02, 2.15, 0.42, 0.42, "N", 0, 2, C.iron); // Panneau jaune SECTEUR

  // Tuyaux muraux, bouches d'aération & affiches de rue sur le grand mur de briques (y = 27.48)
  core.cyl(15.0, 27.44, 2.25, 0.035, 0.035, 24.0, 6, C.copper, 0, 0, Math.PI / 2);
  for (const ax of [5.5, 13.8, 17.6, 32.5, 43.2]) {
    frame(core, decals, ax, 27.48, 1.55, 1.25, 1.1, "S", 3, 1, C.iron);
  }
  for (const vx of [11.5, 24.5, 36.2]) frame(core, decals, vx, 27.48, 2.15, 0.56, 0.38, "S", 3, 3, C.zincDark);
  // Câbles aériens traversant la ruelle + grilles d'évacuation au sol
  for (const cx of [6.5, 18.0, 36.5]) {
    core.cable(cx, 23.02, 3.1, cx, 27.48, 2.55, 0.22, 5, 0.012, C.iron);
    decals.quad(cx, 25.4, 0.015, 0.45, 0.45, "U", 3, 2);
  }
  wallSwitch(core, glow, spans, 15.2, 23.02, 1.35, "N", 4);

  // =================================================================================================
  // 6. COURS & PARKING (y = 27.8..33.4) — Repère : panneaux P, zébra, sorties cour & fourgon
  // =================================================================================================

  // Panneaux P / LIVRAISON et bandes de sécurité jaunes/noires dans le parking et la cour conteneurs
  frame(core, decals, 31.2, 33.36, 2.2, 0.95, 1.15, "S", 2, 2, C.iron);
  frame(core, decals, 14.5, 33.36, 2.2, 0.95, 1.15, "S", 2, 2, C.iron);
  for (let k = 0; k < 4; k++) decals.quad(38.92 + k * 1.05, 28.5, 0.015, 1.05, 0.42, "U", 1, 3); // Zébra quai de livraison
  for (let k = 0; k < 3; k++) decals.quad(8.37 + k * 1.13, 28.5, 0.015, 1.13, 0.42, "U", 1, 3); // Zébra cour conteneurs
  // Butoirs de roues plats au sol devant les voitures garées
  for (const bx of [29.1, 36.1]) rich.box(bx, 30.25, 0.05, 1.8, 0.16, 0.1, C.yellow);
  // Repères hauts des sorties cour (20.6, 31.8) et fourgon (44.8, 29) — sol libre sur 1,5 m
  frame(core, decals, 20.6, 33.36, 2.65, 0.9, 0.32, "S", 1, 2, C.green);
  addGlow(5, 21, C.exitGlow, C.exitOff, 0.85, () => {
    glow.box(20.6, 33.3, 2.88, 0.52, 0.08, 0.08, C.exitGlow, 0, 0.85);
  });
  frame(core, decals, 44.8, 33.36, 2.65, 0.9, 0.32, "S", 1, 2, C.green);
  addGlow(5, 23, C.exitGlow, C.exitOff, 0.85, () => {
    glow.box(44.8, 33.3, 2.88, 0.52, 0.08, 0.08, C.exitGlow, 0, 0.85);
  });
  wallSwitch(core, glow, spans, 19.1, 27.82, 1.35, "N", 5);

  // =================================================================================================
  // 7. ANIMATIONS LÉGÈRES (cran haut/moyen uniquement, coupées si réduire les animations)
  // =================================================================================================

  const live = new THREE.Group();

  // A. 4 enseignes en fer forgé qui se balancent doucement devant les 4 boutiques — 1 InstancedMesh
  const signBag = new MeshBag();
  signBag.box(0, -0.32, 0, 0.04, 0.64, 0.04, C.iron); // Potence horizontale
  signBag.box(0, -0.45, -0.26, 0.045, 0.44, 0.34, C.brass); // Plaque suspendue
  signBag.box(0, -0.45, -0.26, 0.055, 0.36, 0.26, C.navy);
  const signGeo = signBag.build();
  const signXs = [4.0, 15.2, 26.2, 36.8];
  const signMesh = new THREE.InstancedMesh(signGeo, material, signXs.length);
  live.add(signMesh);

  // B. 2 ventilateurs d'extraction (climatisation de la terrasse & ruelle) — 1 InstancedMesh
  const fanBag = new MeshBag();
  fanBag.cyl(0, 0, 0, 0.04, 0.04, 0.06, 6, C.iron, 0, Math.PI / 2);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    fanBag.box(Math.cos(a) * 0.11, 0, Math.sin(a) * 0.11, 0.16, 0.02, 0.055, C.zincDark, 0);
  }
  const fanGeo = fanBag.build();
  const fanSpots: [number, number, number][] = [[29.2, 18.12, 4.05], [17.4, 23.06, 2.4]];
  const fanMesh = new THREE.InstancedMesh(fanGeo, material, fanSpots.length);
  live.add(fanMesh);

  // C. Légère vapeur d'égout / expresso — 1 InstancedMesh (5 boules)
  const steamGeo = new THREE.SphereGeometry(0.065, 6, 5);
  const steamMat = new THREE.MeshBasicMaterial({ color: 0xe6eef2, transparent: true, opacity: 0.22, depthWrite: false });
  const steamMesh = new THREE.InstancedMesh(steamGeo, steamMat, 5);
  live.add(steamMesh);

  // D. 3 pigeons posés sur les rebords hauts (terrasse & toits, zéro gêne au sol) — 1 InstancedMesh
  const birdBag = new MeshBag();
  birdBag.ball(0, 0, 0.07, 0.075, 6, 0x7b848c);
  birdBag.ball(0.065, 0, 0.125, 0.045, 6, 0x626b73);
  birdBag.box(0.11, 0, 0.12, 0.04, 0.02, 0.02, C.yellow);
  birdBag.box(-0.08, 0, 0.06, 0.08, 0.06, 0.02, 0x4b525a);
  const birdGeo = birdBag.build();
  const birdSpots: [number, number, number, number][] = [[27.4, 13.0, 4.34, 0.4], [32.2, 13.0, 4.34, -0.7], [10.3, 8.5, 2.72, 1.2]];
  const birdMesh = new THREE.InstancedMesh(birdGeo, material, birdSpots.length);
  live.add(birdMesh);

  const coreGeo = core.build();
  const coreMesh = new THREE.Mesh(coreGeo, material);
  coreMesh.receiveShadow = true;

  const richGeo = rich.build();
  const richMesh = new THREE.Mesh(richGeo, material);
  richMesh.receiveShadow = true;

  const glowGeo = glow.build();
  const glowMesh = new THREE.Mesh(glowGeo, material);

  const atlasTex = makeRueAtlas();
  const decalGeo = decals.build();
  const decalMat = new THREE.MeshLambertMaterial({ map: atlasTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const decalMesh = new THREE.Mesh(decalGeo, decalMat);
  decalMesh.receiveShadow = true;

  const group = new THREE.Group();
  group.name = "details-rue";
  group.add(coreMesh, decalMesh, glowMesh, richMesh, live);

  let elapsed = 0;
  let isLow = false;

  const poseLive = (t: number): void => {
    for (let i = 0; i < signXs.length; i++) {
      vTmp.set(...tx(signXs[i]!, 12.98, 2.95));
      qTmp.setFromAxisAngle(AXIS_Z, Math.sin(t * 1.4 + i * 1.3) * 0.09);
      sTmp.setScalar(1);
      signMesh.setMatrixAt(i, mTmp.compose(vTmp, qTmp, sTmp));
    }
    signMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < fanSpots.length; i++) {
      const [fx, fy, fz] = fanSpots[i]!;
      vTmp.set(...tx(fx, fy, fz));
      qTmp.setFromAxisAngle(AXIS_Z, t * 4.5 + i);
      sTmp.setScalar(1);
      fanMesh.setMatrixAt(i, mTmp.compose(vTmp, qTmp, sTmp));
    }
    fanMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < 5; i++) {
      const p = (t * 0.4 + i * 0.2) % 1;
      const atBar = i < 2;
      const sx = atBar ? 28.7 : 22.2;
      const sy = atBar ? 17.35 : 5.25;
      const sz = atBar ? 1.56 + p * 0.55 : 0.08 + p * 0.85;
      vTmp.set(...tx(sx + Math.sin(p * 6 + i) * 0.08, sy + Math.cos(p * 5 + i) * 0.06, sz));
      qTmp.identity();
      const sc = 0.65 + p * 1.3;
      sTmp.set(sc, sc * 0.8, sc);
      steamMesh.setMatrixAt(i, mTmp.compose(vTmp, qTmp, sTmp));
    }
    steamMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < birdSpots.length; i++) {
      const [bx, by, bz, yaw] = birdSpots[i]!;
      const hop = Math.max(0, Math.sin(t * 2.2 + i * 2.5) - 0.82) * 0.35;
      vTmp.set(...tx(bx, by, bz + hop));
      qTmp.setFromAxisAngle(UP, yaw + Math.sin(t * 0.7 + i) * 0.35);
      sTmp.setScalar(1);
      birdMesh.setMatrixAt(i, mTmp.compose(vTmp, qTmp, sTmp));
    }
    birdMesh.instanceMatrix.needsUpdate = true;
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
    },
    dispose(): void {
      coreGeo.dispose();
      richGeo.dispose();
      glowGeo.dispose();
      decalGeo.dispose();
      decalMat.dispose();
      atlasTex.dispose();
      signGeo.dispose();
      signMesh.dispose();
      fanGeo.dispose();
      fanMesh.dispose();
      steamGeo.dispose();
      steamMat.dispose();
      steamMesh.dispose();
      birdGeo.dispose();
      birdMesh.dispose();
    },
  };
}
