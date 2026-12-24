import * as THREE from "three";
import { kindsOf } from "../common/matter/kinds.js";
import { gentle } from "../common/prefs.js";
import type { MapDetails } from "./details-casino.js";
import { newRoom } from "./salle/plan.js";
import { split } from "./sight.js";

/*
 * Habillage détaillé de la rue marchande (passe 2) : bijouterie soignée (cible 7,4 ; 20,8), étagères
 * thématisées par boutique recouvrant les blocs génériques, encadrements de portes, lambris/cimaises,
 * usures, flaques de ruelle, prises/interrupteurs, conduits vers le disjoncteur (9,6 ; 23,02) et
 * animations très légères (coupées au cran bas et si réduire les animations).
 * Repère des maps : x est, y nord, z haut ; Three.js : (x, z, -y).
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
      const len = Math.hypot(bx - ax, by - ay, bz - az);
      const g = new THREE.BoxGeometry(len, r * 2, r * 2);
      const p0 = new THREE.Vector3(...tx(ax, ay, az));
      const p1 = new THREE.Vector3(...tx(bx, by, bz));
      const dir = new THREE.Vector3().subVectors(p1, p0).normalize();
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(AXIS_X, dir));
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
    g.setAttribute("kind", new THREE.BufferAttribute(kindsOf(this.col, 1, false), 1));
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

  constructor(private readonly cols = 4, private readonly rows = 4) {}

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
    const cw = 1 / this.cols;
    const rh = 1 / this.rows;
    const u0 = col * cw + pad;
    const u1 = (col + 1) * cw - pad;
    const v1 = 1 - row * rh - pad;
    const v0 = 1 - (row + 1) * rh + pad;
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

/** Atlas opaque 1024×1024 (4×4 tuiles) : affiches, plaques, miroir bijouterie, papier peint, ardoises, grilles. */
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

  // (1,0) Affiche Bijouterie (diamant & écrin)
  tile(1, 0, (ox, oy) => {
    g.fillStyle = "#132236";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#d9b056";
    g.lineWidth = 6;
    g.strokeRect(ox + 12, oy + 12, S - 24, S - 24);
    g.lineWidth = 2;
    g.strokeRect(ox + 22, oy + 22, S - 44, S - 44);
    g.strokeStyle = "#f5dc96";
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(ox + 128, oy + 52);
    g.lineTo(ox + 182, oy + 98);
    g.lineTo(ox + 128, oy + 174);
    g.lineTo(ox + 74, oy + 98);
    g.closePath();
    g.stroke();
    g.beginPath();
    g.moveTo(ox + 74, oy + 98);
    g.lineTo(ox + 182, oy + 98);
    g.moveTo(ox + 128, oy + 52);
    g.lineTo(ox + 102, oy + 98);
    g.lineTo(ox + 128, oy + 174);
    g.lineTo(ox + 154, oy + 98);
    g.closePath();
    g.stroke();
    g.fillStyle = "#f5e6be";
    g.font = "800 24px sans-serif";
    g.fillText("HAUTE JOAILLERIE", ox + 128, oy + 212);
  });

  // (2,0) Affiche Disquaire (vinyle 33T)
  tile(2, 0, (ox, oy) => {
    g.fillStyle = "#c95b38";
    g.fillRect(ox, oy, S, S);
    g.fillStyle = "#1a1c20";
    g.beginPath();
    g.arc(ox + 128, oy + 114, 74, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#353940";
    g.lineWidth = 2;
    for (const r of [58, 46, 36]) {
      g.beginPath();
      g.arc(ox + 128, oy + 114, r, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = "#e8b44c";
    g.beginPath();
    g.arc(ox + 128, oy + 114, 24, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#1a1c20";
    g.beginPath();
    g.arc(ox + 128, oy + 114, 5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#f7ead4";
    g.font = "900 28px sans-serif";
    g.fillText("VINYLES 33T", ox + 128, oy + 216);
  });

  // (3,0) Ardoise du Bar
  tile(3, 0, (ox, oy) => {
    g.fillStyle = "#22272c";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#8a5f3c";
    g.lineWidth = 14;
    g.strokeRect(ox + 7, oy + 7, S - 14, S - 14);
    g.fillStyle = "#f2ebd9";
    g.font = "800 26px sans-serif";
    g.fillText("LE COMPTOIR", ox + 128, oy + 48);
    g.strokeStyle = "#d9b056";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(ox + 44, oy + 70);
    g.lineTo(ox + 212, oy + 70);
    g.stroke();
    g.font = "600 20px sans-serif";
    const items = ["EXPRESSO   2 €", "PRESSION   5 €", "PLANCHE   11 €", "TERRASSE   ↑"];
    items.forEach((it, i) => g.fillText(it, ox + 128, oy + 102 + i * 33));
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
    g.fillText("RADIOS · LIVRES", ox + 128, oy + 132);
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

  // (2,1) Cadran d'horloge murale
  tile(2, 1, (ox, oy) => {
    g.fillStyle = "#2b2e33";
    g.fillRect(ox, oy, S, S);
    g.fillStyle = "#f2ebd8";
    g.beginPath();
    g.arc(ox + 128, oy + 128, 110, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#c89b3c";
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

  // (3,1) Affiches collées de ruelle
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

  // (0,2) Panneau électrique HAUTE TENSION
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

  // (3,2) Plaque d'égout fonte
  tile(3, 2, (ox, oy) => {
    g.fillStyle = "#3f4348";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#222528";
    g.lineWidth = 10;
    g.strokeRect(ox + 10, oy + 10, S - 20, S - 20);
    g.fillStyle = "#1a1c1f";
    for (let x = 28; x < S - 24; x += 26) g.fillRect(ox + x, oy + 26, 13, S - 52);
  });

  // (0,3) Tapis de bijouterie marine et or
  tile(0, 3, (ox, oy) => {
    g.fillStyle = "#192d45";
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#c89b3c";
    g.lineWidth = 10;
    g.strokeRect(ox + 12, oy + 12, S - 24, S - 24);
    g.lineWidth = 3;
    g.strokeRect(ox + 26, oy + 26, S - 52, S - 52);
    g.strokeStyle = "#9e7c34";
    g.beginPath();
    g.moveTo(ox + 128, oy + 46);
    g.lineTo(ox + 210, oy + 128);
    g.lineTo(ox + 128, oy + 210);
    g.lineTo(ox + 46, oy + 128);
    g.closePath();
    g.stroke();
  });

  // (1,3) Zébra jaune/noir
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

  // (2,3) Miroir biseauté de bijouterie / bar (reflet diagonale subtil)
  tile(2, 3, (ox, oy) => {
    const grad = g.createLinearGradient(ox, oy, ox + S, oy + S);
    grad.addColorStop(0, "#8faab8");
    grad.addColorStop(0.45, "#c5d8e0");
    grad.addColorStop(0.55, "#eef5f7");
    grad.addColorStop(0.75, "#9bb4c2");
    grad.addColorStop(1, "#708998");
    g.fillStyle = grad;
    g.fillRect(ox, oy, S, S);
    g.strokeStyle = "#d8b460";
    g.lineWidth = 10;
    g.strokeRect(ox + 5, oy + 5, S - 10, S - 10);
    g.strokeStyle = "rgba(255,255,255,0.45)";
    g.lineWidth = 4;
    g.strokeRect(ox + 18, oy + 18, S - 36, S - 36);
  });

  // (3,3) Bouche d'aération murale / Papier peint rayé (partagé : aération)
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

/** Atlas transparent 1024×512 (4×2 tuiles) : usures de sol, flaques de ruelle, humidité, briques écaillées, papiers, mégots, traces de cadre, papier peint damassé. */
function makeRueWearAtlas(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = S * 4;
  c.height = S * 2;
  const g = c.getContext("2d")!;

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

  // (0,0) Usure de passage sombre douce (devant comptoirs et portes)
  tile(0, 0, (ox, oy) => {
    const r = g.createRadialGradient(ox + 128, oy + 128, 12, ox + 128, oy + 128, 112);
    r.addColorStop(0, "rgba(22, 18, 15, 0.34)");
    r.addColorStop(0.6, "rgba(26, 22, 18, 0.18)");
    r.addColorStop(1, "rgba(26, 22, 18, 0)");
    g.fillStyle = r;
    g.fillRect(ox, oy, S, S);
  });

  // (1,0) Flaque d'eau sombre et brillante dans la ruelle
  tile(1, 0, (ox, oy) => {
    const r = g.createRadialGradient(ox + 124, oy + 128, 18, ox + 128, oy + 128, 108);
    r.addColorStop(0, "rgba(24, 38, 52, 0.62)");
    r.addColorStop(0.72, "rgba(38, 58, 76, 0.45)");
    r.addColorStop(0.88, "rgba(155, 182, 204, 0.28)");
    r.addColorStop(1, "rgba(38, 58, 76, 0)");
    g.fillStyle = r;
    g.beginPath();
    g.ellipse(ox + 128, oy + 128, 106, 82, 0.2, 0, Math.PI * 2);
    g.fill();
  });

  // (2,0) Tache d'humidité au bas des murs / sous gouttière
  tile(2, 0, (ox, oy) => {
    const grad = g.createLinearGradient(ox, oy + S, ox, oy + 20);
    grad.addColorStop(0, "rgba(32, 36, 30, 0.52)");
    grad.addColorStop(0.5, "rgba(42, 46, 38, 0.24)");
    grad.addColorStop(1, "rgba(42, 46, 38, 0)");
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(ox + 20, oy + S);
    g.quadraticCurveTo(ox + 80, oy + 40, ox + 135, oy + 85);
    g.quadraticCurveTo(ox + 190, oy + 30, ox + 236, oy + S);
    g.closePath();
    g.fill();
  });

  // (3,0) Enduit écaillé / briques abîmées apparentes
  tile(3, 0, (ox, oy) => {
    g.fillStyle = "rgba(126, 68, 48, 0.78)";
    g.beginPath();
    g.ellipse(ox + 128, oy + 128, 86, 56, -0.15, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(86, 44, 30, 0.65)";
    for (let y = 92; y <= 156; y += 18) {
      for (let x = 60; x <= 184; x += 34) {
        g.fillRect(ox + x + ((y / 18) % 2) * 14, oy + y, 28, 12);
      }
    }
    g.strokeStyle = "rgba(235, 224, 206, 0.5)";
    g.lineWidth = 4;
    g.beginPath();
    g.ellipse(ox + 128, oy + 128, 88, 58, -0.15, 0, Math.PI * 2);
    g.stroke();
  });

  // (0,1) Journaux, prospectus & mégots épars (sans rectangle de fond!)
  tile(0, 1, (ox, oy) => {
    g.save();
    g.translate(ox + 88, oy + 104);
    g.rotate(-0.24);
    g.fillStyle = "rgba(234, 226, 208, 0.92)";
    g.fillRect(-38, -48, 76, 96);
    g.fillStyle = "rgba(50, 54, 60, 0.75)";
    g.fillRect(-28, -36, 56, 10);
    for (let y = -16; y < 34; y += 12) g.fillRect(-28, y, 56, 4);
    g.restore();
    // Quelques mégots fins
    for (const [mx, my, ang] of [[178, 84, 0.5], [164, 152, -0.8], [198, 180, 1.1], [128, 196, 0.2]] as const) {
      g.save();
      g.translate(ox + mx, oy + my);
      g.rotate(ang);
      g.fillStyle = "rgba(238, 232, 220, 0.9)";
      g.fillRect(-10, -2.5, 14, 5);
      g.fillStyle = "rgba(204, 132, 58, 0.95)";
      g.fillRect(4, -2.5, 6, 5);
      g.restore();
    }
  });

  // (1,1) Pavés abîmés & fissure sombre au sol
  tile(1, 1, (ox, oy) => {
    g.strokeStyle = "rgba(22, 20, 18, 0.72)";
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(ox + 28, oy + 196);
    g.lineTo(ox + 88, oy + 150);
    g.lineTo(ox + 132, oy + 162);
    g.lineTo(ox + 188, oy + 96);
    g.lineTo(ox + 228, oy + 62);
    g.stroke();
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(ox + 132, oy + 162);
    g.lineTo(ox + 164, oy + 206);
    g.stroke();
  });

  // (2,1) Trace de cadre enlevé sur un mur
  tile(2, 1, (ox, oy) => {
    g.fillStyle = "rgba(255, 250, 236, 0.16)";
    g.fillRect(ox + 36, oy + 28, 184, 200);
    g.strokeStyle = "rgba(30, 26, 22, 0.22)";
    g.lineWidth = 6;
    g.strokeRect(ox + 36, oy + 28, 184, 200);
    g.fillStyle = "rgba(30, 26, 22, 0.65)";
    g.beginPath();
    g.arc(ox + 128, oy + 20, 4, 0, Math.PI * 2);
    g.fill();
  });

  // (3,1) Papier peint rayé discret pour la bijouterie
  tile(3, 1, (ox, oy) => {
    g.fillStyle = "rgba(25, 42, 64, 0.18)";
    for (let x = 0; x < S; x += 32) g.fillRect(ox + x, oy, 14, S);
    g.strokeStyle = "rgba(200, 155, 60, 0.26)";
    g.lineWidth = 2;
    for (let x = 14; x < S; x += 32) {
      g.beginPath();
      g.moveTo(ox + x, oy);
      g.lineTo(ox + x, oy + S);
      g.stroke();
    }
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
  gold: 0xe8be54,
  wood: 0x6b472d,
  woodDark: 0x3b2316,
  cream: 0xe8ddc8,
  terracotta: 0xa8553b,
  navy: 0x1a2e4a,
  velvetR: 0x7c1d28,
  green: 0x2e6444,
  red: 0xb8382c,
  yellow: 0xdeb03a,
  paper: 0xf0e7d4,
  vinyl: 0x181a1e,
  glass: 0xb8d4de,
  silver: 0xc2cbd0,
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

/** Encadrement de porte complet (couvre aussi les fentes verticales des linteaux de wallX sans trait sombre). */
function shopDoorFrame(b: MeshBag, x0: number, x1: number, y: number, trim: number, lintel: number = C.woodDark, wallCol: number = C.cream): void {
  const t = 0.09;
  b.box(x0 + 0.01, y, 1.24, t, 0.36, 2.48, trim);
  b.box(x1 - 0.01, y, 1.24, t, 0.36, 2.48, trim);
  b.box((x0 + x1) / 2, y, 2.44, x1 - x0 + 0.2, 0.38, 0.12, lintel);
  // Couvre-joint couleur mur (z = 2.50..3.20) qui masque invisiblement les fentes verticales du linteau
  b.box(x0 + 0.01, y, 2.85, 0.08, 0.32, 0.7, wallCol);
  b.box(x1 - 0.01, y, 2.85, 0.08, 0.32, 0.7, wallCol);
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

/** Prise électrique murale basse (z = 0.35). */
function outlet(b: MeshBag, x: number, y: number, face: "N" | "S" | "E" | "W"): void {
  const nx = face === "E" ? 1 : face === "W" ? -1 : 0;
  const ny = face === "N" ? 1 : face === "S" ? -1 : 0;
  const flatX = nx !== 0;
  b.box(x + nx * 0.012, y + ny * 0.012, 0.36, flatX ? 0.024 : 0.12, flatX ? 0.12 : 0.024, 0.1, C.cream);
  b.box(x + nx * 0.026, y + ny * 0.026, 0.36, flatX ? 0.008 : 0.05, flatX ? 0.05 : 0.008, 0.05, C.iron);
}

function wallBike(b: MeshBag, x: number, y: number, color: number): void {
  for (const dx of [-0.52, 0.52]) {
    b.cyl(x + dx, y, 0.32, 0.31, 0.31, 0.04, 12, C.iron, 0, Math.PI / 2);
    b.cyl(x + dx, y, 0.32, 0.24, 0.24, 0.05, 10, C.zinc, 0, Math.PI / 2);
  }
  b.box(x, y, 0.62, 0.88, 0.03, 0.035, color);
  b.box(x - 0.22, y, 0.46, 0.035, 0.03, 0.42, color);
  b.box(x + 0.36, y, 0.56, 0.035, 0.03, 0.52, color);
  b.box(x + 0.38, y, 0.84, 0.05, 0.34, 0.03, C.iron);
  b.box(x - 0.24, y, 0.72, 0.18, 0.09, 0.04, C.woodDark);
}

/** Enveloppe complètement une étagère générique (`rayon` de place.ts, boîtes ±0.216) pour n'afficher que les vrais produits. */
function wrapShelf(b: MeshBag, cx: number, y0: number, y1: number, facing: "E" | "W", backCol: number, frameCol: number): void {
  const len = y1 - y0;
  const my = (y0 + y1) / 2;
  const dir = facing === "E" ? 1 : -1;
  // Caisson plein centré sur cx (largeur 0.46 = ±0.23) : enferme à 100 % les cubes génériques (±0.216) des deux côtés
  b.box(cx, my, 0.86, 0.46, len - 0.04, 1.66, backCol);
  // Joues d'extrémité et toit propres englobant la niche avant (cx + dir*0.23 .. cx + dir*0.37)
  const shelfX = cx + dir * 0.3;
  for (const sz of [0.46, 0.92, 1.38, 1.71]) {
    b.box(shelfX, my, sz, 0.16, len + 0.04, 0.038, frameCol);
  }
  for (let k = 0; k <= 3; k++) {
    const py = y0 + (len * k) / 3;
    b.box(shelfX, py, 0.87, 0.17, 0.05, 1.72, frameCol);
  }
}

/** Buste présentoir de bijouterie (collier doré sur velours). */
function jewelBust(b: MeshBag, x: number, y: number, z: number, velvet: number): void {
  b.cyl(x, y, z + 0.02, 0.055, 0.045, 0.04, 8, C.brass);
  b.cyl(x, y, z + 0.13, 0.075, 0.042, 0.18, 8, velvet);
  b.cyl(x, y, z + 0.24, 0.032, 0.036, 0.06, 8, velvet);
  // Collier doré posé sur le buste
  b.cyl(x, y, z + 0.175, 0.062, 0.056, 0.022, 8, C.gold);
  b.ball(x - 0.055, y, z + 0.155, 0.018, 6, C.red);
}

/** Construit tout l'habillage détaillé de la rue marchande. */
export function buildRueDetails(material: THREE.Material): MapDetails {
  const core = new MeshBag();
  const rich = new MeshBag();
  /** Menuiseries, plinthes, descentes d'eau et taches de l'ancienne rue : la nouvelle porte les siennes, elles vont dans un sac qu'on ne vide pas. */
  const neuve = newRoom("rue");
  const trim = neuve ? new MeshBag() : core;
  const glow = new MeshBag();
  const decals = new DecalBag(4, 4);
  const wear = new DecalBag(4, 2);
  const spans: GlowSpan[] = [];

  const addGlow = (zone: number, lamp: number, litColor: number, offColor: number, litGlow: number, build: () => void): void => {
    const start = glow.vertexCount();
    build();
    spans.push({ start, count: glow.vertexCount() - start, zone, lamp, litColor, offColor, litGlow });
  };

  // =================================================================================================
  // 1. GRANDE RUE (y = 4..13) — Guirlandes, plaques, gouttières, vélos, usures, mégots & pavés fendus
  // =================================================================================================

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

  for (const [dx, wet] of [[0.68, 0], [13.9, -0.24], [34.1, 0.24], [47.32, 0]] as const) {
    trim.cyl(dx, 4.08, 3.25, 0.045, 0.045, 6.5, 8, C.zinc);
    for (const bz of [1.2, 3.4, 5.6]) trim.box(dx, 4.06, bz, 0.12, 0.1, 0.05, C.zincDark);
    wear.quad(dx + wet, 4.03, 0.48, 0.65, 0.95, "N", 2, 0); // Trace d'humidité sous gouttière
  }
  for (const bx of [3.08, 11.92, 14.58, 22.92, 25.58, 33.92, 36.08, 44.92]) {
    trim.cyl(bx, 12.94, 1.6, 0.036, 0.036, 3.2, 6, C.zinc);
  }

  frame(core, decals, 1.8, 4.02, 3.1, 0.72, 0.42, "N", 0, 0, C.cream);
  frame(core, decals, 46.2, 4.02, 3.1, 0.72, 0.42, "N", 0, 0, C.cream);
  frame(core, decals, 12.4, 4.02, 2.8, 0.72, 0.42, "N", 0, 0, C.cream);

  // Grilles d'égout, fissures de pavés, usure aux portes, journaux et mégots
  for (const gx of [6.5, 16.5, 22.2, 31.8, 41.5]) {
    decals.quad(gx, 5.25, 0.015, 0.48, 0.36, "U", 3, 2);
    decals.quad(gx + 2.5, 11.35, 0.015, 0.48, 0.36, "U", 3, 2);
  }
  for (const [fx, fy, rot] of [[7.8, 7.2, 0.2], [18.2, 8.8, -0.4], [28.4, 6.8, 0.6], [39.5, 8.2, -0.3]] as const) {
    wear.quad(fx, fy, 0.016, 1.4, 1.2, "U", 1, 1, rot); // Pavés abîmés & fissure
  }
  for (const [px, py, rot] of [[8.2, 11.9, 0.3], [19.4, 4.7, -0.5], [32.6, 11.8, 0.7], [40.2, 4.8, -0.2], [12.8, 7.2, 0.1]] as const) {
    wear.quad(px, py, 0.017, 0.72, 0.72, "U", 0, 1, rot); // Prospectus & mégots (fond transparent)
  }
  // Usures sombres devant les portes et autour des kiosques
  for (const [ux, uy] of [[10.3, 12.6], [16.2, 12.6], [32.3, 12.6], [37.7, 12.6], [10.3, 6.9], [36.9, 6.9]] as const) {
    wear.quad(ux, uy, 0.015, 1.7, 1.1, "U", 0, 0);
  }

  core.box(12.2, 4.22, 0.04, 2.6, 0.24, 0.04, C.iron);
  wallBike(core, 11.5, 4.22, C.terracotta);
  wallBike(rich, 13.0, 4.22, C.navy);
  core.box(4.6, 4.14, 1.35, 0.36, 0.24, 0.48, C.yellow);
  core.box(4.6, 4.27, 1.48, 0.26, 0.02, 0.04, C.iron);

  for (const [kx, dx] of [[10.3, 1.33], [36.9, 1.33]] as const) {
    frame(core, decals, kx - dx, 8.5, 0.5, 0.75, 0.65, "W", 3, 1, C.iron);
    frame(core, decals, kx + dx, 8.5, 0.5, 0.75, 0.65, "E", 1, 1, C.iron);
  }
  for (const wx of [4.35, 9.85, 18.15, 23.65, 29.15, 38.15, 43.65]) {
    trim.box(wx, 4.14, 4.66, 0.92, 0.22, 0.16, C.terracotta);
    trim.box(wx, 4.15, 4.78, 0.84, 0.18, 0.12, C.green);
  }
  wallSwitch(core, glow, spans, 13.4, 4.02, 1.35, "N", 0);

  // =================================================================================================
  // 2. GALERIE SUD (x = 14..34, y = 1.8..4)
  // =================================================================================================

  for (let x = 15; x <= 33; x += 4.5) {
    trim.box(x, 3.7, 3.18, 0.6, 0.6, 0.14, C.cream);
    trim.box(x, 3.7, 0.12, 0.58, 0.58, 0.22, C.zincDark);
  }
  // Cimaise et plinthe sur tout le mur du fond de la galerie (y = 1.82)
  trim.box(24.0, 1.82, 1.02, 19.8, 0.05, 0.06, C.wood);
  trim.box(24.0, 1.82, 0.09, 19.8, 0.04, 0.18, C.zincDark);
  frame(core, decals, 17.5, 1.82, 1.95, 1.15, 1.35, "N", 1, 1, C.iron);
  frame(core, decals, 20.4, 1.82, 1.95, 1.15, 1.35, "N", 0, 1, C.iron);
  frame(core, decals, 27.6, 1.82, 1.95, 1.15, 1.35, "N", 1, 1, C.iron);
  frame(core, decals, 22.2, 1.82, 2.45, 0.72, 0.72, "N", 2, 1, C.brass);
  wear.quad(29.8, 1.83, 1.95, 1.1, 1.2, "N", 2, 1); // Trace de cadre enlevé
  for (const [ex, lIdx] of [[24.2, 7], [31.4, 8]] as const) {
    frame(core, decals, ex, 1.82, 2.72, 0.88, 0.3, "N", 1, 2, C.green);
    addGlow(1, lIdx, C.exitGlow, C.exitOff, 0.85, () => {
      glow.box(ex, 1.88, 2.94, 0.52, 0.08, 0.08, C.exitGlow, 0, 0.85);
    });
  }
  wallSwitch(core, glow, spans, 15.0, 1.82, 1.35, "N", 1);

  // =================================================================================================
  // 3. BIJOUTERIE (x = 3..12, y = 13..23) — LA PLUS BELLE PIÈCE (cible 7,4 ; 20,8 dégagée sur 1,5 m)
  // =================================================================================================

  // Encadrements bois & laiton sur les 2 portes (masquent les fentes verticales du linteau sans trait sombre)
  shopDoorFrame(trim, 9.4, 11.2, 13.15, C.woodDark, C.brass, 0xe4d8c4);
  shopDoorFrame(trim, 4.0, 5.8, 22.85, C.woodDark, C.brass, 0xe4d8c4);

  // Lambris, cimaises dorées, plinthes & corniche (découpés autour de la grille d'aération x=11.85, y=18.75..19.75)
  trim.box(3.32, 18.0, 1.02, 0.05, 9.4, 0.06, C.brass);
  trim.box(3.32, 18.0, 3.12, 0.08, 9.4, 0.1, C.woodDark);
  trim.box(3.32, 18.0, 0.1, 0.04, 9.4, 0.2, C.woodDark);
  trim.box(11.68, 15.95, 1.02, 0.05, 5.1, 0.06, C.brass);
  trim.box(11.68, 21.3, 1.02, 0.05, 2.6, 0.06, C.brass);
  trim.box(11.68, 18.0, 3.12, 0.08, 9.4, 0.1, C.woodDark);
  trim.box(11.68, 15.95, 0.1, 0.04, 5.1, 0.2, C.woodDark);
  trim.box(11.68, 21.3, 0.1, 0.04, 2.6, 0.2, C.woodDark);
  // Habillage des paravents encadrant la nouvelle cible double-face (7,4 ; 20,2) et du panneau au-dessus (bbf85f4)
  for (const [x0, x1] of [[4.8, 6.78], [8.02, 9.3]] as const) {
    const cx = (x0 + x1) * 0.5, len = x1 - x0;
    trim.box(cx, 20.2, 0.06, len + 0.02, 0.20, 0.12, C.woodDark);
    trim.box(cx, 20.2, 2.115, len + 0.04, 0.22, 0.045, C.brass);
  }
  core.box(7.4, 20.2, 2.115, 1.38, 0.22, 0.045, C.brass);
  core.box(7.4, 20.2, 1.13, 1.34, 0.20, 0.035, C.brass);
  // Rebord métallique de la trémie ouverte sur le toit de la bijouterie (9,4-10,6 ; 21-22,2)
  core.box(10.0, 20.96, 3.42, 1.36, 0.08, 0.04, C.iron);
  core.box(10.0, 22.24, 3.42, 1.36, 0.08, 0.04, C.iron);
  core.box(9.36, 21.6, 3.42, 0.08, 1.2, 0.04, C.iron);
  core.box(10.64, 21.6, 3.42, 0.08, 1.2, 0.04, C.iron);
  // Mur nord (y = 22.68) : section est de la porte (5.8..11.7)
  trim.box(8.8, 22.68, 1.02, 5.8, 0.05, 0.06, C.brass);
  trim.box(8.8, 22.68, 3.12, 5.8, 0.08, 0.1, C.woodDark);
  trim.box(8.8, 22.68, 0.1, 5.8, 0.04, 0.2, C.woodDark);
  // Panneaux de papier peint rayé élégant au-dessus de la cimaise sur les murs de BIJOUX
  wear.quad(3.33, 18.0, 2.06, 8.8, 1.95, "E", 3, 1);
  wear.quad(11.67, 18.0, 2.06, 8.8, 1.95, "W", 3, 1);
  wear.quad(8.8, 22.67, 2.06, 5.4, 1.95, "S", 3, 1);

  // Grand miroir biseauté doré au fond (mur nord, pièce maîtresse) + affiche Joaillerie à l'ouest + horloge + appliques
  frame(core, decals, 9.6, 22.68, 1.92, 1.35, 1.45, "S", 2, 3, C.brass); // Grand miroir doré de bijouterie
  frame(core, decals, 3.32, 19.4, 1.95, 1.05, 1.25, "E", 1, 0, C.brass); // Affiche Haute Joaillerie
  frame(core, decals, 3.32, 16.0, 1.9, 0.95, 1.3, "E", 2, 3, C.brass); // Miroir d'essayage ouest
  frame(core, decals, 11.68, 20.8, 2.0, 0.72, 0.72, "W", 2, 1, C.brass); // Horloge murale
  // Appliques laiton encadrant le grand miroir nord + boîtier d'alarme rouge au-dessus de la porte arrière
  for (const sx of [8.55, 10.65]) {
    core.box(sx, 22.66, 2.0, 0.12, 0.05, 0.24, C.brass);
    addGlow(2, 10, C.warmBulb, C.offBulb, 0.85, () => {
      glow.cyl(sx, 22.58, 2.05, 0.045, 0.06, 0.18, 8, C.warmBulb, 0.85);
    });
  }
  core.box(6.2, 22.64, 2.65, 0.24, 0.1, 0.24, C.zincDark); // Boîtier alarme
  addGlow(2, 10, C.redLed, C.offBulb, 1.0, () => {
    glow.ball(6.2, 22.58, 2.65, 0.045, 6, C.redLed, 1.0);
  });
  outlet(rich, 3.32, 21.4, "E");
  outlet(rich, 11.68, 14.2, "W");

  // ÉTAGÈRE DE BIJOUTERIE TRANSFORMÉE (x = 9.8..10.4, y = 15.4..19.8, z = 0..1.7) — ZÉRO boîtes génériques !
  wrapShelf(core, 10.1, 15.4, 19.8, "W", C.navy, C.woodDark);
  // Corniche laiton & spots intégrés en haut de la vitrine murale
  core.box(9.8, 17.6, 1.75, 0.18, 4.46, 0.05, C.brass);
  addGlow(2, 10, C.warmBulb, C.offBulb, 0.85, () => {
    for (const sy of [16.1, 17.6, 19.1]) glow.box(9.76, sy, 1.67, 0.05, 0.24, 0.02, C.warmBulb, 0, 0.85);
  });
  // Étage haut (z = 1.40) : 5 bustes à colliers sur velours devant le fond marine
  for (let k = 0; k < 5; k++) jewelBust(core, 9.79, 15.85 + k * 0.85, 1.4, k % 2 ? C.velvetR : C.navy);
  // Étage milieu (z = 0.94) : plateaux velours à bagues, coussins et écrins ouverts
  for (let k = 0; k < 6; k++) {
    const py = 15.75 + k * 0.72;
    core.box(9.79, py, 0.96, 0.13, 0.44, 0.035, k % 2 ? C.velvetR : C.cream);
    rich.box(9.78, py - 0.1, 1.0, 0.06, 0.06, 0.05, C.gold);
    rich.box(9.78, py + 0.1, 1.0, 0.06, 0.06, 0.05, C.silver);
  }
  // Étage bas (z = 0.48) : coffrets de montres & coussins de présentation
  for (let k = 0; k < 5; k++) {
    const py = 15.85 + k * 0.85;
    core.box(9.79, py, 0.54, 0.13, 0.34, 0.1, C.wood);
    rich.box(9.77, py, 0.61, 0.1, 0.22, 0.03, C.gold);
  }

  // COMPTOIR DE BIJOUTERIE (x = 5.6..8.6, y = 17..17.7, z = 1.1) : buste, coussins, balance, loupe, lampe
  core.box(6.15, 17.35, 1.135, 0.66, 0.42, 0.05, C.navy); // Plateau velours à bagues
  for (let k = 0; k < 4; k++) core.box(5.93 + k * 0.14, 17.35, 1.18, 0.065, 0.065, 0.045, k % 2 ? C.velvetR : C.gold);
  jewelBust(core, 6.85, 17.42, 1.1, C.velvetR);
  // Balance de précision en laiton
  core.cyl(7.52, 17.35, 1.12, 0.07, 0.06, 0.04, 8, C.brass);
  core.cyl(7.52, 17.35, 1.28, 0.014, 0.014, 0.3, 6, C.brass);
  core.box(7.52, 17.35, 1.42, 0.34, 0.018, 0.018, C.brass);
  for (const dx of [-0.15, 0.15]) {
    rich.cyl(7.52 + dx, 17.35, 1.32, 0.005, 0.005, 0.18, 4, C.brass);
    rich.cyl(7.52 + dx, 17.35, 1.22, 0.055, 0.065, 0.02, 8, C.gold);
  }
  // Loupe d'orfèvre sur pied + coussin velours + lampe verte
  rich.cyl(7.9, 17.24, 1.17, 0.035, 0.015, 0.14, 6, C.brass);
  rich.cyl(7.9, 17.24, 1.26, 0.06, 0.06, 0.018, 10, C.glass, 0, Math.PI / 2);
  core.cyl(8.3, 17.35, 1.24, 0.05, 0.04, 0.28, 8, C.brass);
  core.cyl(8.3, 17.35, 1.4, 0.12, 0.06, 0.12, 8, C.green);
  addGlow(2, 10, C.warmBulb, C.offBulb, 0.8, () => {
    glow.ball(8.3, 17.35, 1.35, 0.045, 6, C.warmBulb, 0.8);
  });

  // Grand tapis velours marine & or devant le comptoir + usure aux entrées
  decals.quad(7.1, 15.5, 0.015, 3.1, 1.7, "U", 0, 3);
  wear.quad(10.3, 13.8, 0.016, 1.4, 1.0, "U", 0, 0);
  wallSwitch(core, glow, spans, 11.6, 13.32, 1.35, "N", 2);

  // =================================================================================================
  // 4. DISQUES (x = 14.5..23, y = 13..23) — Vinyles, pochettes, guitare, disques d'or, platines
  // =================================================================================================

  shopDoorFrame(trim, 15.3, 17.1, 13.15, C.woodDark, C.iron, 0xc98f62);
  shopDoorFrame(trim, 20.2, 22.0, 22.85, C.woodDark, C.iron, 0xc98f62);

  // ÉTAGÈRE DISQUES TRANSFORMÉE (x = 16.1..16.7, y = 15.4..19.8, face E) : rangées de vinyles 33T !
  wrapShelf(core, 16.4, 15.4, 19.8, "E", C.woodDark, C.wood);
  const sleeveCols = [C.yellow, C.terracotta, C.navy, C.cream, C.green, C.red, C.brass];
  for (const sz of [0.48, 0.94, 1.4]) {
    for (let k = 0; k < 14; k++) {
      const py = 15.62 + k * 0.28;
      // Pochettes de vinyles alignées debout avec léger angle
      core.box(16.71, py, sz + 0.16, 0.13, 0.035, 0.31, sleeveCols[(k * 3 + Math.round(sz * 10)) % sleeveCols.length]!, (k % 3 - 1) * 0.08);
    }
    // Intercalaires blancs de rayon (JAZZ / ROCK / SOUL)
    for (const iy of [16.4, 17.8, 19.1]) rich.box(16.72, iy, sz + 0.2, 0.14, 0.015, 0.36, C.paper);
  }
  // Enceintes de studio sur le haut de l'étagère (z = 1.72)
  core.box(16.58, 16.0, 1.88, 0.24, 0.34, 0.3, C.iron);
  core.box(16.58, 19.1, 1.88, 0.24, 0.34, 0.3, C.iron);

  // Comptoir DISQUES (17.1..20.1, y = 17.35, z = 1.1) : 2 platines, table mixage, bac à vinyles
  for (const px of [17.65, 18.65]) {
    core.box(px, 17.35, 1.14, 0.44, 0.36, 0.08, C.iron);
    core.cyl(px - 0.04, 17.35, 1.19, 0.14, 0.14, 0.015, 12, C.vinyl);
    core.cyl(px - 0.04, 17.35, 1.2, 0.045, 0.045, 0.018, 8, C.terracotta);
  }
  core.box(18.15, 17.35, 1.14, 0.24, 0.34, 0.07, C.zincDark); // Table de mixage
  core.box(19.55, 17.35, 1.2, 0.52, 0.34, 0.2, C.wood); // Bac de comptoir
  for (let k = 0; k < 6; k++) rich.box(19.34 + k * 0.08, 17.35, 1.28, 0.02, 0.3, 0.28, sleeveCols[k % sleeveCols.length]!);

  // Guitare électrique accrochée au mur est + disques d'or + affiches + gaines & prises
  core.box(22.65, 14.8, 1.65, 0.05, 0.32, 0.42, C.terracotta); // Corps guitare
  core.box(22.64, 14.8, 2.15, 0.04, 0.07, 0.65, C.wood); // Manche
  core.box(22.64, 14.8, 2.52, 0.04, 0.1, 0.14, C.woodDark); // Tête
  frame(core, decals, 22.68, 16.5, 1.95, 1.2, 1.2, "W", 2, 0, C.iron);
  frame(core, decals, 22.68, 19.8, 1.95, 1.2, 1.2, "W", 3, 1, C.iron);
  frame(core, decals, 17.4, 22.68, 1.95, 1.25, 1.2, "S", 2, 0, C.iron);
  for (let k = 0; k < 3; k++) {
    rich.box(22.66, 18.15 + (k - 1) * 0.55, 2.55, 0.03, 0.42, 0.42, C.iron);
    rich.cyl(22.64, 18.15 + (k - 1) * 0.55, 2.55, 0.14, 0.14, 0.02, 10, C.brass, 0, 0, Math.PI / 2);
  }
  core.cyl(22.64, 21.8, 1.6, 0.02, 0.02, 3.1, 6, C.zincDark); // Gaine verticale
  outlet(rich, 22.68, 21.5, "W");
  wear.quad(18.6, 16.0, 0.015, 2.8, 1.2, "U", 0, 0);

  // =================================================================================================
  // 5. BAR (x = 25.5..34, y = 13..23) — Bouteilles sur l'étagère, lambris, miroir, expresso, ardoise
  // =================================================================================================

  shopDoorFrame(trim, 31.4, 33.2, 13.15, C.woodDark, C.brass, 0x8ba0a8);
  shopDoorFrame(trim, 26.1, 27.9, 22.85, C.woodDark, C.wood, 0x8ba0a8);

  // Cimaises bois découpées autour des bouches d'aération (y=18.75..19.75), poutres de plafond & miroir
  trim.box(25.82, 15.95, 1.02, 0.05, 5.1, 0.06, C.wood);
  trim.box(25.82, 21.3, 1.02, 0.05, 2.6, 0.06, C.wood);
  trim.box(33.68, 15.95, 1.02, 0.05, 5.1, 0.06, C.wood);
  trim.box(33.68, 21.3, 1.02, 0.05, 2.6, 0.06, C.wood);
  for (const by of [15.5, 18.0, 20.5]) trim.box(29.75, by, 3.14, 8.2, 0.18, 0.14, C.woodDark); // Poutres plafond

  // ÉTAGÈRE BAR TRANSFORMÉE (x = 31.8..32.4, y = 15.4..19.8, face W) : bar à bouteilles et verres !
  wrapShelf(core, 32.1, 15.4, 19.8, "W", C.woodDark, C.wood);
  const botCols = [C.green, C.terracotta, C.velvetR, C.navy, C.yellow, C.wood];
  for (const sz of [0.48, 0.94, 1.4]) {
    for (let k = 0; k < 12; k++) {
      const py = 15.65 + k * 0.34;
      const bc = botCols[(k + Math.round(sz * 7)) % botCols.length]!;
      core.cyl(31.79, py, sz + 0.1, 0.036, 0.034, 0.2, 6, bc);
      core.cyl(31.79, py, sz + 0.24, 0.015, 0.015, 0.09, 6, bc);
      rich.cyl(31.79, py, sz + 0.11, 0.038, 0.038, 0.08, 6, C.cream);
    }
  }
  // Rangée de verres & boîtes à café sur le dessus de l'étagère (z = 1.72)
  for (let k = 0; k < 6; k++) rich.cyl(31.79, 16.0 + k * 0.55, 1.78, 0.035, 0.04, 0.11, 8, C.glass);

  // Comptoir du BAR, de part et d'autre de la vitrine (27.56..28.18 et 29.42..30.3, y = 17.35, z = 1.1)
  core.box(29.72, 17.35, 1.3, 0.48, 0.38, 0.4, C.copper);
  core.cyl(30.12, 17.35, 1.32, 0.045, 0.04, 0.4, 8, C.brass);
  core.cyl(27.98, 17.3, 1.22, 0.14, 0.1, 0.22, 10, C.glass);
  for (let k = 0; k < 4; k++) rich.cyl(27.62 + k * 0.1, 17.56, 1.22, 0.03, 0.02, 0.24, 6, k % 2 ? C.green : C.terracotta);
  for (const cx of [27.7, 30.02, 30.2]) rich.cyl(cx, 17.16, 1.14, 0.032, 0.036, 0.07, 8, C.paper);
  frame(core, decals, 25.82, 18.0, 1.95, 1.35, 1.25, "E", 3, 0, C.wood);
  frame(core, decals, 25.82, 20.6, 1.95, 0.95, 1.2, "E", 2, 3, C.wood); // Miroir bistrot
  frame(core, decals, 30.6, 22.68, 1.95, 1.15, 1.25, "S", 3, 1, C.wood);
  outlet(rich, 25.82, 15.2, "E");
  wear.quad(29.6, 18.5, 0.015, 3.0, 1.2, "U", 0, 0);
  wear.quad(29.6, 16.0, 0.015, 3.0, 1.2, "U", 0, 0);
  wallSwitch(core, glow, spans, 33.6, 13.32, 1.35, "N", 3);

  // =================================================================================================
  // 6. OCCASION / BROCANTE (x = 36..45, y = 13..23) — Radios rétro, livres anciens, chandeliers
  // =================================================================================================

  shopDoorFrame(trim, 36.8, 38.6, 13.15, C.woodDark, C.wood, 0xd8b878);
  shopDoorFrame(trim, 42.2, 44.0, 22.85, C.woodDark, C.wood, 0xd8b878);

  // ÉTAGÈRE OCCASION TRANSFORMÉE (x = 37.6..38.2, y = 15.4..19.8, face E) : radios, piles de livres, curiosités
  wrapShelf(core, 37.9, 15.4, 19.8, "E", C.woodDark, C.wood);
  for (let k = 0; k < 4; k++) {
    const py = 15.9 + k * 1.05;
    // Vieilles radios bois à grille crème
    core.box(38.21, py, 1.52, 0.13, 0.36, 0.22, C.wood);
    rich.box(38.28, py - 0.05, 1.52, 0.015, 0.2, 0.14, C.cream);
    // Piles de livres reliés à l'étage milieu
    for (let b = 0; b < 3; b++) core.box(38.21, py, 0.97 + b * 0.055, 0.13, 0.26, 0.048, [C.velvetR, C.navy, C.green][b]!, b * 0.1);
    // Horloges / boîtes anciennes en bas
    core.box(38.21, py, 0.58, 0.13, 0.28, 0.18, k % 2 ? C.brass : C.copper);
  }
  core.box(39.2, 17.35, 1.2, 0.38, 0.34, 0.18, C.iron);
  core.box(40.15, 17.35, 1.22, 0.42, 0.24, 0.24, C.wood);
  for (let k = 0; k < 4; k++) rich.box(41.05, 17.35, 1.12 + k * 0.05, 0.26, 0.2, 0.045, [C.red, C.navy, C.green, C.terracotta][k]!, (k - 1.5) * 0.12);
  frame(core, decals, 44.68, 18.2, 1.95, 1.25, 1.3, "W", 0, 1, C.wood);
  frame(core, decals, 38.6, 22.68, 1.95, 1.15, 1.2, "S", 2, 1, C.wood);
  wear.quad(40.1, 16.0, 0.015, 2.8, 1.2, "U", 0, 0);

  // =================================================================================================
  // 7. TERRASSE SUR LE TOIT (x = 25.5..34, y = 13..23, z = 3.4)
  // =================================================================================================

  core.cyl(29.8, 20.1, 6.25, 0.028, 0.022, 1.7, 6, C.zinc);
  for (const [az, aw] of [[6.55, 0.9], [6.85, 0.65]] as const) core.box(29.8, 20.1, az, aw, 0.03, 0.03, C.zinc);
  addGlow(3, 16, C.redLed, C.offBulb, 1.0, () => {
    glow.ball(29.8, 20.1, 7.12, 0.055, 6, C.redLed, 1.0);
  });
  core.box(29.2, 18.32, 4.05, 0.72, 0.34, 0.56, C.zinc);
  core.cable(25.6, 13.1, 4.35, 33.9, 13.1, 4.35, 0.25, 6, 0.012, C.iron);
  addGlow(3, 16, C.warmBulb, C.offBulb, 0.85, () => {
    for (let k = 1; k <= 5; k++) {
      const t = k / 6;
      glow.ball(25.6 + (33.9 - 25.6) * t, 13.1, 4.35 - Math.sin(t * Math.PI) * 0.25 - 0.07, 0.05, 6, C.warmBulb, 0.85);
    }
  });
  // Caillebotis bois à lattes sur la terrasse (au lieu d'une dalle unie)
  for (const bx of [26.4, 28.0]) trim.box(bx, 15.6, 3.41, 0.08, 1.55, 0.02, C.woodDark);
  for (let k = 0; k < 6; k++) trim.box(27.2, 14.95 + k * 0.26, 3.428, 2.1, 0.19, 0.018, C.wood);
  rich.box(25.72, 17.5, 3.58, 0.24, 3.4, 0.28, C.terracotta);
  rich.box(25.72, 17.5, 3.76, 0.2, 3.2, 0.14, C.green);
  wear.quad(31.2, 16.5, 3.412, 1.6, 1.3, "U", 1, 0); // Petite flaque de pluie sur le béton terrasse

  // =================================================================================================
  // 8. RUELLE ARRIÈRE (y = 23..27.65) — Conduits, gouttières d'angle, flaques, briques écaillées
  // =================================================================================================

  // Conduits électriques guidant l'œil vers le disjoncteur (9.6, 23.02), dégagés de l'échafaudage (15-20,15 ; 23,05-24,35)
  for (const dx of [-0.14, 0, 0.14]) core.cyl(9.6 + dx, 23.05, 2.58, 0.02, 0.02, 1.24, 6, C.zincDark);
  core.box(9.6, 23.06, 2.02, 0.58, 0.1, 0.08, C.zincDark);
  core.cyl(10.2, 23.06, 3.06, 0.032, 0.032, 8.4, 6, C.zincDark, 0, 0, Math.PI / 2);
  frame(core, decals, 8.85, 23.02, 2.15, 0.42, 0.42, "N", 0, 2, C.iron);
  // Gouttières verticales aux angles arrière des boutiques (habillent aussi les raccords verticaux)
  for (const [k, bx] of [3.04, 11.96, 14.54, 22.96, 25.54, 33.96, 36.04, 44.96].entries()) {
    trim.cyl(bx, 23.04, 1.6, 0.04, 0.04, 3.2, 6, C.zinc);
    // Du côté du mur : au milieu du tuyau, la tache dépasserait du coin.
    wear.quad(bx + (k % 2 ? -0.24 : 0.24), 23.03, 0.45, 0.55, 0.85, "N", 2, 0);
  }
  // Tuyaux, affiches, briques abîmées & taches d'humidité sur le mur nord de ruelle
  core.cyl(15.0, 27.44, 2.25, 0.035, 0.035, 24.0, 6, C.copper, 0, 0, Math.PI / 2);
  for (const ax of [5.5, 13.8, 17.6, 32.5, 44.2]) frame(core, decals, ax, 27.48, 1.55, 1.25, 1.1, "S", 3, 1, C.iron);
  // Pas de fausse bouche d'aération à hauteur d'homme : une grille dessinée se prend pour un passage.
  for (const ex of [2.2, 15.8, 30.6, 36.2]) wear.quad(ex, 27.46, 1.25, 1.1, 0.8, "S", 3, 0); // Enduit / briques abîmées, là où il y a un mur : un passage s'ouvre entre deux
  for (const mx of [12.0, 24.0, 34.5]) wear.quad(mx, 27.46, 0.52, 1.4, 1.0, "S", 2, 0); // Humidité bas de mur
  // Eau / flaques sombres dans le caniveau de la ruelle, fissures & mégots
  for (const [wx, wy, ww, wh] of [[10.8, 25.3, 2.4, 1.4], [19.2, 25.6, 2.8, 1.5], [35.2, 25.4, 2.4, 1.3]] as const) {
    wear.quad(wx, wy, 0.015, ww, wh, "U", 1, 0, 0.15);
  }
  for (const cx of [6.5, 21.8, 36.5]) {
    core.cable(cx, 23.02, 3.1, cx, 27.48, 2.55, 0.22, 5, 0.012, C.iron);
    decals.quad(cx, 25.4, 0.015, 0.45, 0.45, "U", 3, 2);
    wear.quad(cx + 2.2, 24.4, 0.017, 0.72, 0.72, "U", 0, 1, 0.4);
  }
  // Boîtier technique, gaine, enduit écaillé & humidité sur le mur arrière clair de BIJOUX (droite de 09_ruelle)
  core.box(11.15, 23.07, 1.55, 0.32, 0.14, 0.42, C.zincDark);
  core.cyl(11.15, 23.04, 2.38, 0.022, 0.022, 1.35, 6, C.zincDark);
  wear.quad(10.55, 23.03, 1.85, 0.95, 0.72, "N", 3, 0);
  wear.quad(10.8, 23.03, 0.52, 1.2, 0.95, "N", 2, 0);
  wallSwitch(core, glow, spans, 22.4, 23.02, 1.35, "N", 4);

  // Habillage des nouveaux bacs bas de la rue et des cours (bbf85f4) : bordure bois + feuillage à facettes
  const rueBacs: readonly [number, number, number, number][] = [
    [3.0, 6.6, 5.0, 7.2], [20.6, 5.2, 22.0, 5.8], [26.8, 9.6, 27.4, 11.4], [41.8, 10.0, 43.8, 10.6],
    [12.4, 26.6, 14.0, 27.2], [37.4, 28.6, 38.0, 30.0], [19.4, 28.6, 20.0, 30.0], [24.6, 31.4, 26.2, 32.0],
  ];
  const leafPal = [0x2c5c3a, 0x386e44, 0x244d31];
  for (const [x0, y0, x1, y1] of rueBacs) {
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, dx = x1 - x0, dy = y1 - y0;
    trim.box(cx, cy, 1.01, dx + 0.05, dy + 0.05, 0.04, C.woodDark);
    const alongX = dx > dy;
    const len = alongX ? dx : dy;
    const n = Math.max(3, Math.round(len * 2.2));
    for (let k = 0; k < n; k++) {
      const u = -len * 0.36 + (len * 0.72 * k) / (n - 1);
      const off = ((k % 2) * 2 - 1) * 0.05;
      trim.ball(alongX ? cx + u : cx + off, alongX ? cy + off : cy + u, 1.08 + (k % 2) * 0.04, 0.14 + (k % 3) * 0.025, 7, leafPal[k % 3]!);
    }
  }

  // =================================================================================================
  // 9. COURS & PARKING (y = 27.8..33.4)
  // =================================================================================================

  // Habillage du mur de brique séparateur (x = 23.36, face est de 10_cour) : tuyau, affiche, humidité
  core.cyl(23.37, 27.95, 1.3, 0.04, 0.04, 2.6, 6, C.zinc);
  frame(core, decals, 23.36, 32.4, 1.55, 1.0, 0.95, "E", 3, 1, C.iron);
  wear.quad(23.36, 28.8, 0.52, 1.3, 0.95, "E", 2, 0);

  frame(core, decals, 31.2, 33.36, 2.2, 0.95, 1.15, "S", 2, 2, C.iron);
  frame(core, decals, 14.5, 33.36, 2.2, 0.95, 1.15, "S", 2, 2, C.iron);
  for (let k = 0; k < 4; k++) decals.quad(38.92 + k * 1.05, 28.5, 0.015, 1.05, 0.42, "U", 1, 3);
  for (let k = 0; k < 3; k++) decals.quad(8.37 + k * 1.13, 28.5, 0.015, 1.13, 0.42, "U", 1, 3);
  for (const bx of [29.1, 36.1]) rich.box(bx, 30.25, 0.05, 1.8, 0.16, 0.1, C.yellow);
  wear.quad(29.1, 31.4, 0.015, 2.2, 1.5, "U", 0, 0); // Tache d'huile parking
  wear.quad(36.1, 31.4, 0.015, 2.0, 1.4, "U", 0, 0);
  wear.quad(34.0, 33.35, 1.4, 1.2, 0.9, "S", 3, 0); // Enduit écaillé mur parking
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
  // 10. ANIMATIONS LÉGÈRES (cran haut/moyen uniquement, coupées si réduire les animations)
  // =================================================================================================

  const live = new THREE.Group();

  // A. 4 enseignes en fer forgé qui se balancent devant les boutiques
  const signBag = new MeshBag();
  signBag.box(0, -0.32, 0, 0.04, 0.64, 0.04, C.iron);
  signBag.box(0, -0.45, -0.26, 0.045, 0.44, 0.34, C.brass);
  signBag.box(0, -0.45, -0.26, 0.055, 0.36, 0.26, C.navy);
  const signGeo = signBag.build();
  const signXs = [4.0, 15.2, 26.2, 36.8];
  const signMesh = new THREE.InstancedMesh(signGeo, material, signXs.length);
  live.add(signMesh);

  // B. 2 ventilateurs d'extraction (terrasse & ruelle)
  const fanBag = new MeshBag();
  fanBag.cyl(0, 0, 0, 0.04, 0.04, 0.06, 6, C.iron, 0, Math.PI / 2);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    fanBag.box(Math.cos(a) * 0.11, 0, Math.sin(a) * 0.11, 0.16, 0.02, 0.055, C.zincDark, 0);
  }
  const fanGeo = fanBag.build();
  const fanSpots: [number, number, number][] = [[29.2, 18.12, 4.05], [28.6, 23.06, 2.4]];
  const fanMesh = new THREE.InstancedMesh(fanGeo, material, fanSpots.length);
  live.add(fanMesh);

  // C. Caméra de surveillance au plafond de la bijouterie (balayage lent vers la cible 7,4 ; 20,8)
  const camBag = new MeshBag();
  camBag.box(0, 0.12, 0, 0.12, 0.28, 0.1, C.iron);
  camBag.cyl(0, 0.28, 0, 0.04, 0.05, 0.08, 8, C.zinc, 0, Math.PI / 2);
  camBag.ball(0.04, 0.27, 0.025, 0.016, 6, C.redLed, 1.0);
  const camGeo = camBag.build();
  const camMesh = new THREE.InstancedMesh(camGeo, material, 1);
  live.add(camMesh);

  // D. Vapeur d'égout & expresso du Bar
  const steamGeo = new THREE.SphereGeometry(0.065, 6, 5);
  const steamMat = new THREE.MeshBasicMaterial({ color: 0xe6eef2, transparent: true, opacity: 0.22, depthWrite: false });
  const steamMesh = new THREE.InstancedMesh(steamGeo, steamMat, 5);
  live.add(steamMesh);

  // E. 3 pigeons posés en hauteur
  const birdBag = new MeshBag();
  birdBag.ball(0, 0, 0.07, 0.075, 6, 0x7b848c);
  birdBag.ball(0.065, 0, 0.125, 0.045, 6, 0x626b73);
  birdBag.box(0.11, 0, 0.12, 0.04, 0.02, 0.02, C.yellow);
  birdBag.box(-0.08, 0, 0.06, 0.08, 0.06, 0.02, 0x4b525a);
  const birdGeo = birdBag.build();
  const birdSpots: [number, number, number, number][] = [[27.4, 13.0, 4.34, 0.4], [32.2, 13.0, 4.34, -0.7], [10.3, 8.5, 2.72, 1.2]];
  const birdMesh = new THREE.InstancedMesh(birdGeo, material, birdSpots.length);
  live.add(birdMesh);

  // Un pan par quartier : grande rue, boutiques, ruelle et cours, moitié ouest et moitié est.
  const quarter = (x: number, y: number): number => (y < 13 ? 0 : y < 23 ? 1 : 2) * 2 + (x < 24 ? 0 : 1);
  const coreMesh = new THREE.Group().add(...split(core.build(), quarter).map((g) => new THREE.Mesh(g, material)));
  const richMesh = new THREE.Group().add(...split(rich.build(), quarter).map((g) => new THREE.Mesh(g, material)));

  const glowGeo = glow.build();
  const glowMesh = new THREE.Mesh(glowGeo, material);

  const atlasTex = makeRueAtlas();
  const decalGeo = decals.build();
  const decalMat = new THREE.MeshLambertMaterial({ map: atlasTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const decalMesh = new THREE.Mesh(decalGeo, decalMat);
  decalMesh.receiveShadow = true;

  const wearTex = makeRueWearAtlas();
  const wearGeo = wear.build();
  const wearMat = new THREE.MeshLambertMaterial({ map: wearTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const wearMesh = new THREE.Mesh(wearGeo, wearMat);
  wearMesh.receiveShadow = true;

  const group = new THREE.Group();
  group.name = "details-rue";
  group.add(coreMesh, decalMesh, glowMesh, richMesh, live);
  if (!neuve) group.add(wearMesh);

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

    vTmp.set(...tx(11.35, 22.35, 3.04));
    qTmp.setFromAxisAngle(UP, 2.4 + Math.sin(t * 0.5) * 0.45);
    sTmp.setScalar(1);
    camMesh.setMatrixAt(0, mTmp.compose(vTmp, qTmp, sTmp));
    camMesh.instanceMatrix.needsUpdate = true;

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
    parts: [...coreMesh.children, ...richMesh.children] as THREE.Mesh[],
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
      for (const m of [...coreMesh.children, ...richMesh.children] as THREE.Mesh[]) m.geometry.dispose();
      glowGeo.dispose();
      decalGeo.dispose();
      decalMat.dispose();
      atlasTex.dispose();
      wearGeo.dispose();
      wearMat.dispose();
      wearTex.dispose();
      signGeo.dispose();
      signMesh.dispose();
      fanGeo.dispose();
      fanMesh.dispose();
      camGeo.dispose();
      camMesh.dispose();
      steamGeo.dispose();
      steamMat.dispose();
      steamMesh.dispose();
      birdGeo.dispose();
      birdMesh.dispose();
    },
  };
}
