import * as THREE from "three";
import { kindsOf } from "../common/matter/kinds.js";
import { fineMatter } from "./matters.js";
import { split } from "./sight.js";
import { newRoom } from "./salle/plan.js";
import { gentle } from "../common/prefs.js";

/*
 * Habillage détaillé du casino (passe 2) : couronne-horloge 4 faces, tables et bar garnis,
 * chariots de jetons et sacs numérotés, tabourets renversés, casiers et planning en coulisses,
 * moniteurs sécurité au coffre, cimaises/prises/usures/humidité, luminaires commutables par zone
 * et par lampe, boîtiers d'interrupteurs et conduits vers le disjoncteur (34,17 ; 26,6).
 * Repère des maps : x est, y nord, z haut ; Three.js : (x, z, -y).
 */

export interface MapDetails {
  /** Détails posés dans la scène (sans collision). */
  group: THREE.Group;
  /** Pans fixes, qu'on ne dessine que s'ils se voient (sight.ts). */
  parts: readonly THREE.Mesh[];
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

const tx = (x: number, y: number, z: number): [number, number, number] => [x, z, -y];

const cTmp = new THREE.Color();
const mTmp = new THREE.Matrix4();
const vTmp = new THREE.Vector3();
const qTmp = new THREE.Quaternion();
const sTmp = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);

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

  /** Triangle brut en repère Three.js (x, z, -y) avec normale calculée par cross(b-a, c-a). */
  tri(a: [number, number, number], b: [number, number, number], c: [number, number, number], color: number, glow = 0): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    cTmp.setHex(color);
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(cTmp.r, cTmp.g, cTmp.b);
      this.glow.push(glow);
      this.tint.push(0);
    }
  }

  quad(a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number], color: number, glow = 0): void {
    this.tri(a, b, c, color, glow);
    this.tri(a, c, d, color, glow);
  }

  /**
   * Baguette moulurée à arêtes biseautées (5..8 mm) le long d'une face verticale orientée par (nx, ny).
   * En repère local (u le long du panneau, z haut, out vers l'extérieur) : 3 bandes (biseau bas, plat, biseau haut) = 6 tris.
   */
  chamferH(
    cx: number, cy: number, nx: number, ny: number,
    u0: number, u1: number, z0: number, z1: number,
    outBase: number, outFace: number, bev: number, color: number,
  ): void {
    const rx = -ny, ry = nx;
    const pt = (u: number, z: number, out: number): [number, number, number] => tx(cx + rx * u + nx * out, cy + ry * u + ny * out, z);
    const za = Math.min(z0 + bev, (z0 + z1) * 0.5);
    const zb = Math.max(z1 - bev, (z0 + z1) * 0.5);
    this.quad(pt(u0, z0, outBase), pt(u1, z0, outBase), pt(u1, za, outFace), pt(u0, za, outFace), color);
    this.quad(pt(u0, za, outFace), pt(u1, za, outFace), pt(u1, zb, outFace), pt(u0, zb, outFace), color);
    this.quad(pt(u0, zb, outFace), pt(u1, zb, outFace), pt(u1, z1, outBase), pt(u0, z1, outBase), color);
  }

  /** Montant vertical biseauté (6 mm sur les chants gauche/droit) sur une face orientée par (nx, ny) : 6 tris. */
  chamferV(
    cx: number, cy: number, nx: number, ny: number,
    u0: number, u1: number, z0: number, z1: number,
    outBase: number, outFace: number, bev: number, color: number,
  ): void {
    const rx = -ny, ry = nx;
    const pt = (u: number, z: number, out: number): [number, number, number] => tx(cx + rx * u + nx * out, cy + ry * u + ny * out, z);
    const ua = Math.min(u0 + bev, (u0 + u1) * 0.5);
    const ub = Math.max(u1 - bev, (u0 + u1) * 0.5);
    this.quad(pt(u0, z0, outBase), pt(ua, z0, outFace), pt(ua, z1, outFace), pt(u0, z1, outBase), color);
    this.quad(pt(ua, z0, outFace), pt(ub, z0, outFace), pt(ub, z1, outFace), pt(ua, z1, outFace), color);
    this.quad(pt(ub, z0, outFace), pt(u1, z0, outBase), pt(u1, z1, outBase), pt(ub, z1, outFace), color);
  }

  /** Triangle avec normales et teintes lissées par sommet (pour capitonnage bombé doux sans arête vive). */
  triN(
    a: [number, number, number], na: [number, number, number], ca: number,
    b: [number, number, number], nb: [number, number, number], cb: number,
    c: [number, number, number], nc: [number, number, number], cc: number,
  ): void {
    const verts: readonly [[number, number, number], [number, number, number], number][] = [[a, na, ca], [b, nb, cb], [c, nc, cc]];
    for (const [p, n, hex] of verts) {
      this.pos.push(p[0], p[1], p[2]);
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      this.nor.push(n[0] / l, n[1] / l, n[2] / l);
      cTmp.setHex(hex);
      this.col.push(cTmp.r, cTmp.g, cTmp.b);
      this.glow.push(0);
      this.tint.push(0);
    }
  }

  /**
   * Velours capitonné 3D bombé à normales lissées (~25 cm de côté, creux doux de 2 cm, sommet rond) + clous de laiton.
   * `domed = true` : coussin convexe à 8 triangles (épaulements bombés à 62 % de hauteur, sommet plat-rond à normale pure,
   * transition douce vers les creux des clous) ; `false` : 4 triangles à normales analytiques lissées (zéro arête vive).
   */
  tuftedVelvet(
    cx: number, cy: number, nx: number, ny: number,
    u0: number, u1: number, z0: number, z1: number,
    outRec: number, outPeak: number, colTop: number, colMid: number, colCrease: number, tackCol: number,
    domed = true,
  ): void {
    const rx = -ny, ry = nx;
    const pt = (u: number, z: number, out: number): [number, number, number] => tx(cx + rx * u + nx * out, cy + ry * u + ny * out, z);
    // Convertit une normale locale (lu = droite, lz = haut, lout = face) en normale Three.js
    const nLoc = (lu: number, lz: number, lout: number): [number, number, number] => {
      const gx = rx * lu + nx * lout;
      const gy = ry * lu + ny * lout;
      return [gx, lz, -gy];
    };
    const w = u1 - u0;
    const h = z1 - z0;
    const nxCells = Math.max(2, Math.round(w / 0.40));
    const nyCells = Math.max(2, Math.round(h / 0.36));
    const du = w / nxCells;
    const dz = h / nyCells;
    const outMid = outRec + (outPeak - outRec) * 0.64; // Profil convexe bombé (sommet rond, zéro pyramide pointue)
    const clampU = (u: number): number => Math.max(u0, Math.min(u1, u));
    const clampZ = (z: number): number => Math.max(z0, Math.min(z1, z));
    const nFlat = nLoc(0, 0, 1);
    // Normales continues aux creux (nFlat = zéro rupture lumineuse entre losanges voisins) et courbure douce sur les épaulements
    const nNE = nLoc(0.36, 0.42, 0.83);
    const nNW = nLoc(-0.36, 0.42, 0.83);
    const nSE = nLoc(0.36, -0.42, 0.83);
    const nSW = nLoc(-0.36, -0.42, 0.83);
    const nN = nLoc(0, 0.24, 0.97);
    const nS = nLoc(0, -0.24, 0.97);
    const nE = nLoc(0.24, 0, 0.97);
    const nW = nLoc(-0.24, 0, 0.97);

    const pillow = (uc: number, zc: number): void => {
      const m = pt(uc, zc, outPeak);
      const pN = pt(uc, clampZ(zc + dz * 0.5), outRec);
      const pS = pt(uc, clampZ(zc - dz * 0.5), outRec);
      const pE = pt(clampU(uc + du * 0.5), zc, outRec);
      const pW = pt(clampU(uc - du * 0.5), zc, outRec);
      if (domed) {
        // 4 épaulements convexes partagés sans fissure : sommet rond bombé, creux doux uniforme autour du clou
        const pNE = pt(clampU(uc + du * 0.25), clampZ(zc + dz * 0.25), outMid);
        const pSE = pt(clampU(uc + du * 0.25), clampZ(zc - dz * 0.25), outMid);
        const pSW = pt(clampU(uc - du * 0.25), clampZ(zc - dz * 0.25), outMid);
        const pNW = pt(clampU(uc - du * 0.25), clampZ(zc + dz * 0.25), outMid);
        this.triN(m, nFlat, colTop, pE, nFlat, colCrease, pNE, nNE, colMid);
        this.triN(m, nFlat, colTop, pNE, nNE, colMid, pN, nFlat, colCrease);
        this.triN(m, nFlat, colTop, pS, nFlat, colCrease, pSE, nSE, colMid);
        this.triN(m, nFlat, colTop, pSE, nSE, colMid, pE, nFlat, colCrease);
        this.triN(m, nFlat, colTop, pW, nFlat, colCrease, pSW, nSW, colMid);
        this.triN(m, nFlat, colTop, pSW, nSW, colMid, pS, nFlat, colCrease);
        this.triN(m, nFlat, colTop, pN, nFlat, colCrease, pNW, nNW, colMid);
        this.triN(m, nFlat, colTop, pNW, nNW, colMid, pW, nFlat, colCrease);
      } else {
        this.triN(m, nFlat, colTop, pE, nE, colCrease, pN, nN, colCrease);
        this.triN(m, nFlat, colTop, pS, nS, colCrease, pE, nE, colCrease);
        this.triN(m, nFlat, colTop, pW, nW, colCrease, pS, nS, colCrease);
        this.triN(m, nFlat, colTop, pN, nN, colCrease, pW, nW, colCrease);
      }
    };

    const tack = (ub: number, zb: number): void => {
      const r = 0.010;
      const t = pt(ub, zb + r, outRec + 0.004);
      const b = pt(ub, zb - r, outRec + 0.004);
      const l = pt(ub - r, zb, outRec + 0.004);
      const ri = pt(ub + r, zb, outRec + 0.004);
      const top = pt(ub, zb, outRec + 0.013);
      this.triN(top, nFlat, tackCol, t, nN, tackCol, l, nW, tackCol);
      this.triN(top, nFlat, tackCol, b, nS, tackCol, ri, nE, tackCol);
    };

    for (let i = 0; i < nxCells; i++) {
      const uc = u0 + (i + 0.5) * du;
      for (let j = 0; j < nyCells; j++) pillow(uc, z0 + (j + 0.5) * dz);
    }
    for (let i = 1; i < nxCells; i++) {
      const ub = u0 + i * du;
      for (let j = 1; j < nyCells; j++) pillow(ub, z0 + j * dz);
    }
    for (let i = 0; i < nxCells; i++) {
      const uc = u0 + (i + 0.5) * du;
      for (let j = 1; j < nyCells; j++) tack(uc, z0 + j * dz);
    }
    for (let i = 1; i < nxCells; i++) {
      const ub = u0 + i * du;
      for (let j = 0; j < nyCells; j++) tack(ub, z0 + (j + 0.5) * dz);
    }
  }

  /**
   * Petite équerre d'angle en laiton patiné moulée en L (4,2 cm × 1,4 cm) avec vis ronde saillante dans le coude.
   * `sU` = +1 (coin gauche vers droite) ou -1 (coin droit vers gauche) ; `sZ` = +1 (coin bas vers haut) ou -1 (coin haut vers bas).
   */
  cornerBracket(
    cx: number, cy: number, nx: number, ny: number,
    uCorner: number, zCorner: number, sU: 1 | -1, sZ: 1 | -1,
    outBase: number, colPlate: number, colScrew: number,
  ): void {
    const rx = -ny, ry = nx;
    const pt = (u: number, z: number, out: number): [number, number, number] => tx(cx + rx * u + nx * out, cy + ry * u + ny * out, z);
    const arm = 0.044;
    const w = 0.014;
    const outTop = outBase + 0.004;
    const q = (ua: number, ub: number, za: number, zb: number, out: number, col: number): void => {
      const u0 = Math.min(ua, ub), u1 = Math.max(ua, ub);
      const z0 = Math.min(za, zb), z1 = Math.max(za, zb);
      this.quad(pt(u0, z0, out), pt(u1, z0, out), pt(u1, z1, out), pt(u0, z1, out), col);
    };
    // Bras horizontal + bras vertical en L (laiton vieilli moulé)
    q(uCorner, uCorner + sU * arm, zCorner, zCorner + sZ * w, outTop, colPlate);
    q(uCorner, uCorner + sU * w, zCorner + sZ * w, zCorner + sZ * arm, outTop, colPlate);
    // Petite tête de vis bombée au centre du coude de l'équerre (2 tris)
    const su = uCorner + sU * (w * 0.55);
    const sz = zCorner + sZ * (w * 0.55);
    const r = 0.0045;
    const tip = pt(su, sz, outTop + 0.004);
    this.tri(tip, pt(su - r, sz, outTop), pt(su, sz - r, outTop), colScrew);
    this.tri(tip, pt(su + r, sz, outTop), pt(su, sz + r, outTop), colScrew);
  }

  /**
   * Plante basse découpée en 3 espèces pour les bacs du casino (zéro boule à facettes) :
   *   0 = palmier d'intérieur (palmes arquées retombantes),
   *   1 = sansevieria Art Déco (lames dressées effilées),
   *   2 = aspidistra / fougère (larges feuilles arquées pointues en rosette).
   */
  planterSpecies(x: number, y: number, z: number, species: 0 | 1 | 2, seed: number, full: boolean): void {
    // Feuille découpée effilée à double face (4 tris par feuille : silhouette losangée arquée, zéro boule)
    const blade = (ang: number, tilt: number, len: number, wBase: number, droop: number, colA: number, colB: number): void => {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const px = -sa, py = ca;
      const p0 = tx(x, y, z);
      const r1 = len * 0.48 * Math.sin(tilt);
      const z1 = z + len * 0.48 * Math.cos(tilt);
      const p1L = tx(x + ca * r1 - px * wBase, y + sa * r1 - py * wBase, z1);
      const p1R = tx(x + ca * r1 + px * wBase, y + sa * r1 + py * wBase, z1);
      const r2 = len * Math.sin(tilt + droop);
      const z2 = z + len * Math.cos(tilt + droop);
      const tip = tx(x + ca * r2, y + sa * r2, Math.max(z + 0.02, z2));
      this.tri(p0, p1L, p1R, colA);
      this.tri(p1L, tip, p1R, colA);
      this.tri(p0, p1R, p1L, colB);
      this.tri(p1R, tip, p1L, colB);
    };

    if (species === 0) {
      // Palmier Kentia : palmes arquées retombantes (touffe fournie)
      const n = full ? 5 : 3;
      for (let k = 0; k < n; k++) {
        const a = seed + (k / n) * Math.PI * 2 + (k % 2) * 0.22;
        blade(a, 0.46 + (k % 3) * 0.16, 0.28 + (k % 3) * 0.045, 0.036, 0.48, 0x2a623b, 0x1e482b);
      }
    } else if (species === 1) {
      // Sansevieria Art Déco : lames dressées pointues en bouquet serré
      const n = full ? 5 : 3;
      for (let k = 0; k < n; k++) {
        const a = seed + (k / n) * Math.PI * 2 + 0.35;
        blade(a, 0.12 + (k % 3) * 0.10, 0.24 + (k % 3) * 0.055, 0.028, 0.04, 0x357444, 0x205231);
      }
    } else {
      // Aspidistra / fougère : larges feuilles en rosette basse généreuse
      const n = full ? 5 : 3;
      for (let k = 0; k < n; k++) {
        const a = seed + (k / n) * Math.PI * 2;
        blade(a, 0.58 + (k % 3) * 0.16, 0.24 + (k % 2) * 0.045, 0.054, 0.38, 0x265836, 0x386e44);
      }
    }
  }

  /** Jupe ou tenture à plis verticaux continus en accordéon (velours) : zéro fente, relief franc aux lampes. */
  pleatedDrape(
    cx: number, cy: number, nx: number, ny: number,
    u0: number, u1: number, z0: number, z1: number,
    outRec: number, outPeak: number, foldPitch: number, colA: number, colB: number,
  ): void {
    const rx = -ny, ry = nx;
    const pt = (u: number, z: number, out: number): [number, number, number] => tx(cx + rx * u + nx * out, cy + ry * u + ny * out, z);
    const n = Math.max(3, Math.round((u1 - u0) / foldPitch));
    const step = (u1 - u0) / n;
    for (let k = 0; k < n; k++) {
      const ua = u0 + k * step;
      const um = ua + step * 0.5;
      const ub = ua + step;
      this.quad(pt(ua, z0, outRec), pt(um, z0, outPeak), pt(um, z1, outPeak), pt(ua, z1, outRec), colA);
      this.quad(pt(um, z0, outPeak), pt(ub, z0, outRec), pt(ub, z1, outRec), pt(um, z1, outPeak), colB);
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
    g.setAttribute("kind", new THREE.BufferAttribute(kindsOf(this.col, 1), 1));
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

/** Atlas opaque 1024×1024 (4×4 tuiles) d'affiches Art Déco, cadrans, planning mural, tableaux et signalétique. */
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

  // (0,0) Affiche Art Déco ROULETTE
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

  // (1,0) Carte des cocktails LE BAR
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
    ["COCKTAILS", "CHAMPAGNE", "BOURBON", "EXPRESSO"].forEach((l, i) => g.fillText(l, ox + 128, oy + 108 + i * 30));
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

  // (0,1) Tableau Art Déco A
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

  // (1,1) Tableau Art Déco B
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

  // (2,1) Plaque SALLE OUEST · MACHINES
  tile(2, 1, (ox, oy) => {
    decoFrame(ox, oy, "#163b2f", "#e0b34c");
    g.fillStyle = "#f6e5bc";
    g.font = "800 32px sans-serif";
    g.fillText("MACHINES", ox + 128, oy + 104);
    g.fillStyle = "#e0b34c";
    g.font = "700 22px sans-serif";
    g.fillText("AILE OUEST", ox + 128, oy + 158);
  });

  // (3,1) Plaque BAR · SALON EST
  tile(3, 1, (ox, oy) => {
    decoFrame(ox, oy, "#42161c", "#e0b34c");
    g.fillStyle = "#f6e5bc";
    g.font = "800 32px sans-serif";
    g.fillText("BAR · SALON", ox + 128, oy + 104);
    g.fillStyle = "#e0b34c";
    g.font = "700 22px sans-serif";
    g.fillText("AILE EST", ox + 128, oy + 158);
  });

  // (0,2) Plaque SALON VIP · BALCON
  tile(0, 2, (ox, oy) => {
    decoFrame(ox, oy, "#182438", "#e0b34c");
    g.fillStyle = "#f6e5bc";
    g.font = "800 32px sans-serif";
    g.fillText("SALON VIP", ox + 128, oy + 104);
    g.fillStyle = "#e0b34c";
    g.font = "700 22px sans-serif";
    g.fillText("BALCON · ÉTAGE", ox + 128, oy + 158);
  });

  // (1,2) Planning mural de service & rondes (coulisses)
  tile(1, 2, (ox, oy) => {
    g.fillStyle = "#485058";
    g.fillRect(ox, oy, S, S);
    g.fillStyle = "#ece9df";
    g.fillRect(ox + 10, oy + 10, S - 20, S - 20);
    g.fillStyle = "#22344a";
    g.fillRect(ox + 10, oy + 10, S - 20, 38);
    g.fillStyle = "#f4f2eb";
    g.font = "800 20px sans-serif";
    g.fillText("PLANNING · RONDES", ox + 128, oy + 30);
    // Grille horaire colorée
    g.strokeStyle = "#b5b8bc";
    g.lineWidth = 2;
    for (let x = 22; x <= 234; x += 42) {
      g.beginPath();
      g.moveTo(ox + x, oy + 54);
      g.lineTo(ox + x, oy + 236);
      g.stroke();
    }
    for (let y = 54; y <= 236; y += 30) {
      g.beginPath();
      g.moveTo(ox + 22, oy + y);
      g.lineTo(ox + 234, oy + y);
      g.stroke();
    }
    const blocks: [number, number, number, string][] = [
      [26, 60, 76, "#c95b38"], [110, 90, 118, "#2a6b4e"], [68, 120, 76, "#d9a238"], [152, 150, 76, "#2c5482"], [26, 180, 118, "#a8362a"],
    ];
    for (const [bx, by, bw, col] of blocks) {
      g.fillStyle = col;
      g.fillRect(ox + bx, oy + by, bw, 18);
    }
  });

  // (2,2) Panneau électrique HAUTE TENSION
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

  // (3,2) Plaque sécurité COFFRE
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

  // (0,3) Plaque SORTIE
  tile(0, 3, (ox, oy) => {
    decoFrame(ox, oy, "#174d35", "#e2f5e6");
    g.fillStyle = "#e8fff0";
    g.font = "900 44px sans-serif";
    g.fillText("SORTIE", ox + 128, oy + 128);
  });

  // (1,3) Tapis d'accueil velours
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

  // (2,3) Zébra sécurité jaune/noir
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

/** Atlas transparent 1024×512 (4×2 tuiles) : usure moquette/marbre, cartes/mégots au sol, humidité, traces de cadre, marquages sacs numérotés. */
function makeCasinoWearAtlas(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = S * 4;
  c.height = S * 2;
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

  // (0,0) Usure de passage douce (devant le bar, les portes et les machines)
  tile(0, 0, (ox, oy) => {
    const r = g.createRadialGradient(ox + 128, oy + 128, 14, ox + 128, oy + 128, 114);
    r.addColorStop(0, "rgba(18, 8, 10, 0.36)");
    r.addColorStop(0.62, "rgba(22, 10, 12, 0.18)");
    r.addColorStop(1, "rgba(22, 10, 12, 0)");
    g.fillStyle = r;
    g.fillRect(ox, oy, S, S);
  });

  // (1,0) Cartes tombées, serviettes & jetons épars au sol
  tile(1, 0, (ox, oy) => {
    for (const [cx, cy, rot, red] of [[86, 104, 0.35, true], [148, 148, -0.5, false], [116, 178, 0.9, true]] as const) {
      g.save();
      g.translate(ox + cx, oy + cy);
      g.rotate(rot);
      g.fillStyle = "rgba(244, 238, 224, 0.92)";
      g.fillRect(-16, -24, 32, 48);
      g.fillStyle = red ? "rgba(180, 38, 34, 0.9)" : "rgba(28, 30, 34, 0.9)";
      g.fillRect(-6, -8, 12, 16);
      g.restore();
    }
    // Petits jetons tombés
    for (const [jx, jy, col] of [[182, 92, "#c83830"], [196, 112, "#d8a83c"], [62, 152, "#24588c"]] as const) {
      g.fillStyle = col;
      g.beginPath();
      g.arc(ox + jx, oy + jy, 10, 0, Math.PI * 2);
      g.fill();
    }
  });

  // (2,0) Tache d'humidité (coulisses & coffre)
  tile(2, 0, (ox, oy) => {
    const grad = g.createLinearGradient(ox, oy + S, ox, oy + 24);
    grad.addColorStop(0, "rgba(28, 24, 20, 0.5)");
    grad.addColorStop(0.55, "rgba(38, 32, 26, 0.22)");
    grad.addColorStop(1, "rgba(38, 32, 26, 0)");
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(ox + 22, oy + S);
    g.quadraticCurveTo(ox + 88, oy + 36, ox + 140, oy + 92);
    g.quadraticCurveTo(ox + 195, oy + 38, ox + 234, oy + S);
    g.closePath();
    g.fill();
  });

  // (3,0) Trace de cadre décroché sur un mur
  tile(3, 0, (ox, oy) => {
    g.fillStyle = "rgba(255, 246, 225, 0.14)";
    g.fillRect(ox + 36, oy + 28, 184, 200);
    g.strokeStyle = "rgba(28, 20, 16, 0.24)";
    g.lineWidth = 6;
    g.strokeRect(ox + 36, oy + 28, 184, 200);
    g.fillStyle = "rgba(28, 20, 16, 0.65)";
    g.beginPath();
    g.arc(ox + 128, oy + 20, 4, 0, Math.PI * 2);
    g.fill();
  });

  // (0,1) Étiquette pochoir sacs numérotés ("01", "04", "07")
  tile(0, 1, (ox, oy) => {
    g.fillStyle = "rgba(44, 34, 26, 0.85)";
    g.font = "900 96px monospace";
    g.fillText("01", ox + 128, oy + 128);
  });
  tile(1, 1, (ox, oy) => {
    g.fillStyle = "rgba(44, 34, 26, 0.85)";
    g.font = "900 96px monospace";
    g.fillText("04", ox + 128, oy + 128);
  });
  tile(2, 1, (ox, oy) => {
    g.fillStyle = "rgba(44, 34, 26, 0.85)";
    g.font = "900 96px monospace";
    g.fillText("07", ox + 128, oy + 128);
  });

  // (3,1) Tache de verre renversé (près du tabouret renversé du bar)
  tile(3, 1, (ox, oy) => {
    const r = g.createRadialGradient(ox + 128, oy + 128, 10, ox + 128, oy + 128, 96);
    r.addColorStop(0, "rgba(72, 28, 16, 0.62)");
    r.addColorStop(0.75, "rgba(96, 42, 20, 0.35)");
    r.addColorStop(1, "rgba(96, 42, 20, 0)");
    g.fillStyle = r;
    g.beginPath();
    g.ellipse(ox + 128, oy + 128, 96, 74, -0.3, 0, Math.PI * 2);
    g.fill();
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const C = {
  // Teintes calibrées sur art/blender/tripot/matieres.py & kinds.ts (noyer, velours, laiton exacts)
  brass: 0xc79a4b,
  brassDark: 0x9a7434,
  walnut: 0x4a3024,
  walnutLit: 0x5a3324,
  walnutPanel: 0x6e4629,
  cream: 0xe6dac2,
  velvet: 0x6d1a20,
  velvetLit: 0x7a222b,
  velvetDark: 0x54191f,
  emerald: 0x1e6046,
  gold: 0xe0a64a,
  silver: 0xbcc4ca,
  steel: 0x4b525a,
  steelDark: 0x2c3138,
  locker: 0x505c64,
  copper: 0x9c5a38,
  glass: 0xb4cfd8,
  bottleG: 0x255a3b,
  bottleA: 0xa65f22,
  bottleR: 0x7d1c24,
  card: 0xf4eee0,
  sack: 0xc8b48e,
  sackRope: 0x6e5234,
  chipR: 0xb82e2a,
  chipB: 0x25548c,
  chipG: 0x24724a,
  chipW: 0xeee6d4,
  warmBulb: 0xffe4ad,
  offBulb: 0x564e44,
  exitGlow: 0x9ce8b4,
  exitOff: 0x2e4536,
  redLed: 0xe83b2e,
  screenG: 0x58c982,
} as const;

function chipStack(b: MeshBag, x: number, y: number, z: number, count: number, color: number): void {
  const h = count * 0.012;
  b.cyl(x, y, z + h / 2, 0.028, 0.028, h, 8, color);
  b.cyl(x, y, z + h + 0.002, 0.02, 0.02, 0.004, 8, C.chipW);
}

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

function bottle(b: MeshBag, x: number, y: number, z: number, color: number, h = 0.28): void {
  b.cyl(x, y, z + h * 0.34, 0.036, 0.035, h * 0.68, 8, color);
  b.cyl(x, y, z + h * 0.78, 0.034, 0.014, h * 0.2, 8, color);
  b.cyl(x, y, z + h * 0.94, 0.014, 0.014, h * 0.12, 8, C.gold);
  b.cyl(x, y, z + h * 0.38, 0.037, 0.037, h * 0.26, 8, C.cream);
}

function champagneBucket(b: MeshBag, x: number, y: number, z: number): void {
  b.cyl(x, y, z + 0.11, 0.08, 0.105, 0.22, 10, C.silver);
  b.cyl(x, y, z + 0.215, 0.095, 0.095, 0.015, 10, C.glass);
  b.cyl(x + 0.02, y, z + 0.24, 0.034, 0.016, 0.18, 8, C.bottleG, 0, 0, -0.22);
  b.cyl(x + 0.042, y, z + 0.33, 0.015, 0.015, 0.06, 8, C.gold, 0, 0, -0.22);
}

/** Sac de jetons en toile numéroté (posés sur chariot ou au sol contre un mur, jamais confondu avec déguisement). */
function coinSack(b: MeshBag, w: DecalBag, x: number, y: number, z: number, numTile: 0 | 1 | 2, face: "N" | "S" | "E" | "W"): void {
  b.cyl(x, y, z + 0.14, 0.16, 0.12, 0.28, 10, C.sack);
  b.cyl(x, y, z + 0.29, 0.06, 0.06, 0.04, 8, C.sackRope);
  b.cyl(x, y, z + 0.33, 0.055, 0.1, 0.07, 8, C.sack);
  const nx = face === "E" ? 0.155 : face === "W" ? -0.155 : 0;
  const ny = face === "N" ? 0.155 : face === "S" ? -0.155 : 0;
  w.quad(x + nx, y + ny, z + 0.15, 0.18, 0.18, face, numTile, 1);
}

/** Petit chariot bas porte-jetons (métal et toile, bas 0,55 m, clairement distinct du chariot-bar déguisement). */
function coinCart(b: MeshBag, w: DecalBag, x: number, y: number, yaw = 0, numTile: 0 | 1 | 2 = 0, sackFace: "N" | "S" | "E" | "W" = "S"): void {
  b.box(x, y, 0.12, 0.72, 0.42, 0.04, C.steelDark, yaw);
  b.box(x, y, 0.42, 0.7, 0.4, 0.035, C.steel, yaw);
  // Quatre roulettes basses et poignée
  for (const dx of [-0.28, 0.28]) for (const dy of [-0.16, 0.16]) {
    const cx = x + dx * Math.cos(yaw) - dy * Math.sin(yaw);
    const cy = y + dx * Math.sin(yaw) + dy * Math.cos(yaw);
    b.cyl(cx, cy, 0.05, 0.045, 0.045, 0.03, 8, C.steelDark, 0, Math.PI / 2);
    b.cyl(cx, cy, 0.27, 0.018, 0.018, 0.3, 6, C.brassDark);
  }
  const hx = x - 0.35 * Math.cos(yaw);
  const hy = y - 0.35 * Math.sin(yaw);
  b.box(hx, hy, 0.54, 0.03, 0.42, 0.24, C.steelDark, yaw);
  // Sacs de jetons & piles de jetons sur le plateau
  coinSack(b, w, x + 0.14 * Math.cos(yaw), y + 0.14 * Math.sin(yaw), 0.44, numTile, sackFace);
  chipStack(b, x - 0.14 * Math.cos(yaw), y - 0.14 * Math.sin(yaw), 0.44, 6, C.gold);
  chipStack(b, x - 0.04 * Math.cos(yaw), y - 0.04 * Math.sin(yaw), 0.44, 5, C.chipR);
}

/** Tabouret renversé au sol (couché à plat, aucune confusion avec le tabouret debout déguisement). */
function knockedStool(b: MeshBag, x: number, y: number): void {
  // Assise rouge couchée sur la tranche (rayon 0.19)
  b.cyl(x, y, 0.2, 0.19, 0.19, 0.065, 12, C.velvet, 0, 0, Math.PI / 2);
  // Pieds horizontaux étendus au sol vers +X
  b.cyl(x + 0.34, y, 0.2, 0.025, 0.025, 0.62, 8, C.brass, 0, 0, Math.PI / 2);
  b.cyl(x + 0.64, y, 0.17, 0.17, 0.17, 0.03, 12, C.brassDark, 0, 0, Math.PI / 2);
}

/** Bloc de 3 casiers vestiaires métalliques plats contre un mur (profondeur 0,28 m). */
function lockerBank(b: MeshBag, x: number, y: number, face: "N" | "S"): void {
  const dir = face === "N" ? 1 : -1;
  b.box(x, y + dir * 0.14, 0.96, 1.44, 0.28, 1.92, C.locker);
  for (let k = -1; k <= 1; k++) {
    const lx = x + k * 0.46;
    b.box(lx, y + dir * 0.285, 0.96, 0.42, 0.015, 1.82, C.steel);
    b.box(lx, y + dir * 0.295, 1.66, 0.26, 0.01, 0.18, C.steelDark); // Aérations
    b.box(lx + 0.14, y + dir * 0.3, 1.05, 0.03, 0.02, 0.1, C.brass); // Poignée / cadenas
  }
}

function outlet(b: MeshBag, x: number, y: number, face: "N" | "S" | "E" | "W"): void {
  const nx = face === "E" ? 1 : face === "W" ? -1 : 0;
  const ny = face === "N" ? 1 : face === "S" ? -1 : 0;
  const flatX = nx !== 0;
  b.box(x + nx * 0.012, y + ny * 0.012, 0.36, flatX ? 0.024 : 0.12, flatX ? 0.12 : 0.024, 0.1, C.brass);
  b.box(x + nx * 0.026, y + ny * 0.026, 0.36, flatX ? 0.008 : 0.05, flatX ? 0.05 : 0.008, 0.05, C.walnut);
}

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

function frame(b: MeshBag, d: DecalBag, x: number, y: number, z: number, w: number, h: number, face: "N" | "S" | "E" | "W", col: number, row: number, trim: number = C.brass): void {
  const off = 0.032;
  const dx = face === "E" ? off : face === "W" ? -off : 0;
  const dy = face === "N" ? off : face === "S" ? -off : 0;
  const flatX = face === "E" || face === "W";
  b.box(x + dx * 0.45, y + dy * 0.45, z, flatX ? 0.03 : w + 0.1, flatX ? w + 0.1 : 0.03, h + 0.1, trim);
  d.quad(x + dx, y + dy, z, w, h, face, col, row);
}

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

/** Construit tout l'habillage détaillé du casino. */
export function buildCasinoDetails(material: THREE.Material): MapDetails {
  const core = new MeshBag();
  const rich = new MeshBag();
  /** La nouvelle salle porte déjà son habillage : ici, seulement ce qui l'entoure. */
  const neuve = newRoom("casino");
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
  // 1. GRANDE SALLE CENTRALE (x = 12..34, y = 8..28) — calé sur le plan fixé 0751cd4
  // =================================================================================================

  if (!neuve) {
  doorFrameX(core, 20, 26, 8, 0, 2.8);
  doorFrameY(core, 11, 14, 12, 0, 2.8);
  doorFrameY(core, 22.25, 23.85, 12, 0, 2.4); // Porte verrouillable ouest (1,60 m)
  doorFrameY(core, 12.25, 13.85, 34, 0, 2.4); // Porte verrouillable est (1,60 m)
  doorFrameY(core, 22, 25, 34, 0, 2.8);
  doorFrameX(core, 13, 14.6, 28, 0, 2.4);
  doorFrameX(core, 31.4, 33, 28, 0, 2.4);
  // Encadrement laiton du passe-plat du bar (x = 34, y = 19.55..20.95, z = 1..2)
  core.box(34.0, 20.25, 1.01, 0.42, 1.52, 0.05, C.brass);
  core.box(34.0, 20.25, 2.02, 0.38, 1.52, 0.08, C.walnut);
  for (const py of [19.53, 20.97]) core.box(34.0, py, 1.5, 0.36, 0.06, 1.0, C.walnut);

  // Cimaises laiton découpées autour des bouches d'aération (y=17.25..18.25) et du passe-plat (19.55..20.95)
  core.box(12.17, 15.7, 0.98, 0.05, 2.6, 0.06, C.brass);
  core.box(12.17, 20.2, 0.98, 0.05, 3.4, 0.06, C.brass);
  core.box(33.83, 15.6, 0.98, 0.05, 2.8, 0.06, C.brass);

  // Couronne-horloge 4 faces sur la colonne centrale (23, 18, z = 3.2)
  core.box(23, 18, 3.2, 1.32, 1.32, 0.88, C.walnut);
  core.box(23, 18, 2.72, 1.44, 1.44, 0.12, C.brass);
  core.box(23, 18, 3.68, 1.44, 1.44, 0.12, C.brass);
  for (const [fx, fy, face] of [[23, 17.34, "S"], [23, 18.66, "N"], [22.34, 18, "W"], [23.66, 18, "E"]] as const) {
    frame(core, decals, fx, fy, 3.2, 0.72, 0.72, face, 3, 0, C.gold);
  }
  // Plots d'angle de la scène creuse (dessus à z = 1,12 m)
  for (const px of [21.22, 24.78]) for (const py of [16.22, 19.78]) {
    core.box(px, py, 1.17, 0.24, 0.24, 0.1, C.brass);
    rich.cyl(px, py, 1.30, 0.07, 0.09, 0.16, 8, C.walnut);
  }
  // Habillage de la jupe de scène (z = 0..1,02 m) : baguette laiton biseautée (z=1,07), plis verticaux velours & galon doré en bas
  for (const py of [15.98, 20.02]) core.box(23.0, py, 1.07, 4.06, 0.04, 0.05, C.brass);
  for (const px of [20.98, 25.02]) core.box(px, 18.0, 1.07, 0.04, 4.06, 0.05, C.brass);
  const skirtRuns: readonly [number, number, number, number][] = [
    [21, 16, 22, 16.12], [23.2, 16, 25, 16.12], [21, 19.88, 22.6, 20], [23.8, 19.88, 25, 20],
    [21, 16, 21.12, 17.4], [21, 18.6, 21.12, 20], [24.88, 16, 25, 17.6], [24.88, 18.8, 25, 20],
  ];
  for (const [x0, y0, x1, y1] of skirtRuns) {
    const alongX = x1 - x0 > y1 - y0;
    const len = alongX ? x1 - x0 : y1 - y0;
    const halfT = (alongX ? y1 - y0 : x1 - x0) * 0.5;
    const cx = (x0 + x1) * 0.5;
    const cy = (y0 + y1) * 0.5;
    const nx = alongX ? 0 : x0 < 23 ? -1 : 1;
    const ny = alongX ? (y0 < 18 ? -1 : 1) : 0;
    // Galon doré biseauté en bas (laiton brillant, +2,2 cm ≤ 3 cm)
    core.chamferH(cx, cy, nx, ny, -len * 0.5, len * 0.5, 0.015, 0.075, halfT + 0.004, halfT + 0.022, 0.008, C.gold);
    // Plis verticaux continus de velours bordeaux (cran haut/moyen ; cran bas garde la jupe pleine)
    rich.pleatedDrape(cx, cy, nx, ny, -len * 0.5, len * 0.5, 0.075, 1.02, halfT + 0.005, halfT + 0.025, 0.14, C.velvet, C.velvetDark);
  }

  // Habillage des 2 tables de roulette (posé sur le drap, z=0.778) : piles de jetons, râteau de croupier, verres
  for (const [rx, ry] of [[17.2, 14.2], [29.2, 20.8]] as const) {
    chipStack(core, rx - 0.65, ry + 0.25, 0.778, 6, C.chipR);
    chipStack(core, rx - 0.56, ry + 0.34, 0.778, 4, C.chipB);
    chipStack(core, rx + 0.62, ry - 0.3, 0.778, 5, C.gold);
    rich.box(rx + 0.35, ry + 0.55, 0.798, 0.68, 0.025, 0.02, C.brass, 0.4);
    rich.box(rx + 0.66, ry + 0.68, 0.803, 0.03, 0.16, 0.03, C.brass, 0.4);
    drinkGlass(rich, rx - 0.78, ry - 0.28, 0.778, false, C.bottleA);
    drinkGlass(rich, rx + 0.72, ry + 0.18, 0.778, true, C.gold);
    wear.quad(rx, ry - 1.55, 0.015, 1.3, 1.3, "U", 1, 0, 0.3); // Cartes et jetons tombés près des tables
  }

  // Table de cartes sud déplacée en (23 ; 9,85) selon 0751cd4
  const cardTables: [number, number][] = [[17.1, 21.0], [29.1, 14.8], [23.0, 9.85], [23.0, 24.2]];
  cardTables.forEach(([cx, cy], i) => {
    core.box(cx - 0.52, cy + 0.18, 0.91, 0.16, 0.26, 0.12, C.walnut);
    core.box(cx + 0.06, cy + 0.22, 0.87, 0.42, 0.14, 0.04, C.brassDark);
    chipStack(core, cx - 0.24, cy - 0.18, 0.85, 5, C.chipR);
    chipStack(core, cx - 0.14, cy - 0.24, 0.85, 3, C.chipG);
    chipStack(core, cx + 0.36, cy - 0.16, 0.85, 4, C.chipB);
    for (let k = 0; k < 4; k++) rich.box(cx - 0.22 + k * 0.14, cy - 0.02 + (k % 2) * 0.04, 0.855, 0.065, 0.095, 0.008, C.card, (k - 1.5) * 0.18);
    if (i % 2 === 0) champagneBucket(rich, cx + 0.64, cy + 0.12, 0.85);
    else drinkGlass(rich, cx + 0.62, cy - 0.18, 0.85, false, C.bottleA);
    wear.quad(cx, cy - 0.85, 0.014, 1.8, 1.0, "U", 0, 0);
  });

  }
  frame(core, decals, 12.16, 17.8, 2.15, 1.3, 0.95, "E", 2, 1);
  frame(core, decals, 33.84, 18.85, 2.15, 1.1, 0.9, "W", 3, 1);
  frame(core, decals, 15.6, 8.16, 2.0, 1.15, 1.35, "N", 0, 0);
  frame(core, decals, 29.5, 8.16, 2.0, 1.15, 1.35, "N", 0, 1);
  frame(core, decals, 19.6, 27.84, 2.0, 1.15, 1.35, "S", 1, 1);
  frame(core, decals, 26.4, 27.84, 2.0, 1.15, 1.35, "S", 0, 0);
  if (!neuve) for (const [sx, sy, face] of [[12.16, 15.8, "E"], [12.16, 20.0, "E"], [33.84, 16.0, "W"], [33.84, 21.45, "W"]] as const) {
    sconce(core, glow, spans, sx, sy, 2.15, face, 0, 0);
  }
  wallSwitch(core, glow, spans, 12.16, 14.8, 1.35, "E", 0);

  // =================================================================================================
  // 1b. HABILLAGE HAUTE FINITION DES CLOISONS, ÎLOTS, BACS & TENTURES (bbf85f4, budget ≤ 15 000 tris)
  //     Couleurs exactes matieres.py (noyer/velours/laiton), arêtes biseautées 6-8 mm, débord ≤ 3 cm (> 0,20 m).
  // =================================================================================================

  const dressParavent = (x0: number, y0: number, x1: number, y1: number, tuftMode: "domed" | "smooth" | "none"): void => {
    if (neuve) return;
    const alongX = x1 - x0 > y1 - y0;
    const len = alongX ? x1 - x0 : y1 - y0;
    const halfT = (alongX ? y1 - y0 : x1 - x0) * 0.5; // 0.08 m
    const cx = (x0 + x1) * 0.5;
    const cy = (y0 + y1) * 0.5;
    const faces: readonly [number, number][] = alongX ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
    const nBays = Math.max(1, Math.round(len / 1.2));
    const bayW = len / nBays;

    // 1. Traverse haute moulurée & biseautée (z = 2,02..2,125 m, débord +2,6 cm ≤ 3 cm) + chapeau laiton
    core.box(cx, cy, 2.105, alongX ? len + 0.044 : halfT * 2 + 0.052, alongX ? halfT * 2 + 0.052 : len + 0.044, 0.042, C.brass);

    // 2. Montants verticaux en noyer 6 × 8 cm à chaque bout et tous les ~1,20 m + sabots laiton + pieds en T (débord 10 cm ≤ 12 cm)
    for (let k = 0; k <= nBays; k++) {
      const u = -len * 0.5 + k * bayW;
      const isEnd = k === 0 || k === nBays;
      // Aux bouts, quatre millimètres dehors : à fleur du volume, les deux faces scintilleraient.
      const uPos = isEnd ? (k === 0 ? u + 0.026 : u - 0.026) : u;
      const px = alongX ? cx + uPos : cx;
      const py = alongX ? cy : cy + uPos;
      // Montant noyer 6 cm × 21,2 cm (débord +2,6 cm/face ≤ 3 cm)
      core.box(px, py, 1.07, alongX ? 0.06 : halfT * 2 + 0.052, alongX ? halfT * 2 + 0.052 : 0.06, 2.02, C.walnut);
      // Sabot de laiton patiné en pied de montant (z = 0,05..0,17 m) — sur les faces visibles
      for (const [nx, ny] of faces) {
        const rx = -ny, ry = nx;
        const pt = (uu: number, zz: number, out: number): [number, number, number] => tx(cx + rx * uu + nx * out, cy + ry * uu + ny * out, zz);
        const uS = alongX ? (ny < 0 ? uPos : -uPos) : (nx > 0 ? uPos : -uPos);
        core.quad(pt(uS - 0.034, 0.05, halfT + 0.029), pt(uS + 0.034, 0.05, halfT + 0.029), pt(uS + 0.034, 0.17, halfT + 0.029), pt(uS - 0.034, 0.17, halfT + 0.029), C.brassDark);
      }
      // Pied en T au sol aux extrémités (débord 10 cm par côté ≤ 12 cm, hauteur 5,5 cm < 0,20 m)
      if (isEnd) {
        core.box(px, py, 0.028, alongX ? 0.09 : halfT * 2 + 0.20, alongX ? halfT * 2 + 0.20 : 0.09, 0.055, C.walnut);
      }
    }

    // 3. Habillage des deux grandes faces : panneau lambris noyer (< 0,90 m), moulures biseautées, velours capitonné bombé (> 0,90 m) & petites équerres moulées
    for (const [nx, ny] of faces) {
      core.chamferH(cx, cy, nx, ny, -len * 0.5, len * 0.5, 2.02, 2.085, halfT + 0.008, halfT + 0.026, 0.007, C.walnutLit);
      core.chamferH(cx, cy, nx, ny, -len * 0.5, len * 0.5, 0.87, 0.93, halfT + 0.006, halfT + 0.024, 0.006, C.walnutLit);
      const rx = -ny, ry = nx;
      const pt = (u: number, z: number, out: number): [number, number, number] => tx(cx + rx * u + nx * out, cy + ry * u + ny * out, z);
      core.quad(pt(-len * 0.5, 0.04, halfT + 0.014), pt(len * 0.5, 0.04, halfT + 0.014), pt(len * 0.5, 0.14, halfT + 0.014), pt(-len * 0.5, 0.14, halfT + 0.014), C.walnut);
      // Les matières travaillées ont déjà leur lambris à cette place.
      if (!fineMatter.get()) core.quad(pt(-len * 0.5, 0.14, halfT + 0.006), pt(len * 0.5, 0.14, halfT + 0.006), pt(len * 0.5, 0.87, halfT + 0.006), pt(-len * 0.5, 0.87, halfT + 0.006), C.walnutPanel);
      core.quad(pt(-len * 0.5, 0.93, halfT + 0.005), pt(len * 0.5, 0.93, halfT + 0.005), pt(len * 0.5, 2.02, halfT + 0.005), pt(-len * 0.5, 2.02, halfT + 0.005), C.velvetDark);

      for (let k = 0; k < nBays; k++) {
        const ua = -len * 0.5 + k * bayW + (k === 0 ? 0.062 : 0.032);
        const ub = -len * 0.5 + (k + 1) * bayW - (k === nBays - 1 ? 0.062 : 0.032);
        if (ub - ua < 0.25) continue;
        // Petites équerres en L moulées (laiton patiné 4,4 × 1,4 cm) avec tête de vis dorée
        if (tuftMode !== "none") {
          rich.cornerBracket(cx, cy, nx, ny, ua, 2.02, 1, -1, halfT + 0.024, C.brassDark, C.gold);
          rich.cornerBracket(cx, cy, nx, ny, ub, 2.02, -1, -1, halfT + 0.024, C.brassDark, C.gold);
          rich.cornerBracket(cx, cy, nx, ny, ua, 0.93, 1, 1, halfT + 0.024, C.brassDark, C.gold);
          rich.cornerBracket(cx, cy, nx, ny, ub, 0.93, -1, 1, halfT + 0.024, C.brassDark, C.gold);
          rich.tuftedVelvet(cx, cy, nx, ny, ua, ub, 0.94, 2.01, halfT + 0.006, halfT + 0.026, C.velvetLit, C.velvet, C.velvetDark, C.gold, tuftMode === "domed");
        } else {
          rich.chamferH(cx, cy, nx, ny, ua + 0.04, ub - 0.04, 1.96, 1.995, halfT + 0.006, halfT + 0.02, 0.005, C.brassDark);
        }
      }
    }
  };

  // Cœur du salon (autour de la scène et de la cible) : capitonnage bombé 8 triangles à normales lissées
  const paraventsDomed: readonly [number, number, number, number][] = [
    [20.5, 13.52, 22.38, 13.68], [23.62, 13.52, 25.5, 13.68],
    [18.92, 15.6, 19.08, 18.8], [26.92, 18.0, 27.08, 21.5],
  ];
  for (const [x0, y0, x1, y1] of paraventsDomed) dressParavent(x0, y0, x1, y1, "domed");
  // Reste du salon central & cloisons périphériques : capitonnage à normales analytiques lissées (budget strict ≤ 15 000 tris)
  for (const [x0, y0, x1, y1] of [
    [18.92, 10.2, 19.08, 14.0], [18.92, 20.4, 19.08, 23.4],
    [26.92, 13.2, 27.08, 16.4], [26.92, 23.1, 27.08, 25.4],
    [19.0, 11.12, 20.6, 11.28], [22.2, 11.12, 23.8, 11.28], [25.4, 11.12, 27.0, 11.28],
    [19.0, 21.42, 21.0, 21.58], [22.6, 21.42, 25.4, 21.58],
    [15.8, 17.32, 18.9, 17.48], [27.1, 17.12, 30.0, 17.28],
    [15.12, 9.6, 15.28, 12.0], [30.52, 22.0, 30.68, 24.4],
  ] as const) dressParavent(x0, y0, x1, y1, "smooth");
  // Entrée, coffre et 4 chicanes du couloir de service (cadre noyer, traverses biseautées, sabots & pieds en T)
  for (const [x0, y0, x1, y1] of [
    [20.5, 36.92, 22.38, 37.08], [23.62, 36.92, 25.5, 37.08], [21.4, 33.7, 24.6, 33.86],
    [12.9, 4.6, 13.06, 7.85], [32.94, 4.6, 33.1, 7.85],
    [11.4, 28.15, 11.56, 29.7], [17.8, 29.3, 17.96, 30.85], [27.8, 28.15, 27.96, 29.7], [34.6, 29.3, 34.76, 30.85],
  ] as const) dressParavent(x0, y0, x1, y1, "none");

  // Panneau (1,12..2,10 m) au-dessus des deux vitrines cibles (bbf85f4) : traverse haute biseautée + chant laiton + capitonnage lissé
  for (const ty of [13.6, 37.0]) {
    if (neuve) continue;
    core.box(23.0, ty, 2.095, 1.36, 0.21, 0.055, C.walnut);
    core.box(23.0, ty, 2.126, 1.38, 0.216, 0.014, C.brass);
    core.box(23.0, ty, 1.135, 1.34, 0.20, 0.04, C.walnut);
    for (const ny of [-1, 1] as const) {
      core.chamferH(23.0, ty, 0, ny, -0.66, 0.66, 1.12, 1.16, 0.085, 0.104, 0.006, C.brass);
      rich.tuftedVelvet(23.0, ty, 0, ny, -0.60, 0.60, 1.17, 2.02, 0.086, 0.106, C.velvetLit, C.velvet, C.velvetDark, C.gold, false);
    }
  }
  // Bordures laiton autour des deux puits du balcon (4,4-5,6 ; 40,4-41,6) et de la trappe des combles (26,4-27,6 ; 37,8-39)
  for (const [x0, y0, x1, y1] of [[4.4, 4.4, 5.6, 5.6], [40.4, 4.4, 41.6, 5.6], [26.4, 37.8, 27.6, 39.0]] as const) {
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, dx = x1 - x0, dy = y1 - y0;
    core.box(cx, y0 - 0.04, 3.615, dx + 0.16, 0.08, 0.03, C.brass);
    core.box(cx, y1 + 0.04, 3.615, dx + 0.16, 0.08, 0.03, C.brass);
    core.box(x0 - 0.04, cy, 3.615, 0.08, dy, 0.03, C.brass);
    core.box(x1 + 0.04, cy, 3.615, 0.08, dy, 0.03, C.brass);
  }

  // Habillage des 4 îlots (1,75 m) : plinthe en retrait, corniche biseautée, panneaux moulurés sur grandes faces, chants de laiton
  const dressCabinet = (x0: number, y0: number, x1: number, y1: number, h: number, withUrns: boolean): void => {
    if (neuve) return;
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5;
    const dx = x1 - x0, dy = y1 - y0;
    const isTall = h > 1.4;
    // Plinthe en retrait (z = 0..0,10 m) + bandeau de socle + corniche haute moulurée avec chant de laiton
    core.box(cx, cy, 0.13, dx + 0.028, dy + 0.028, 0.06, C.walnutLit);
    if (isTall) core.box(cx, cy, h - 0.015, dx + 0.052, dy + 0.052, 0.05, C.walnut);
    core.box(cx, cy, h + 0.012, dx + 0.056, dy + 0.056, isTall ? 0.016 : 0.036, C.brass);
    // Le laiton n'est qu'un chant : dedans, un plateau de noyer.
    if (isTall) core.box(cx, cy, h + 0.016, dx - 0.03, dy - 0.03, 0.018, C.walnutLit);
    // Chants d'angle verticaux en laiton sur les 4 arêtes (îlots en volume, bacs sur grandes faces)
    if (isTall) {
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        core.box(cx + sx * (dx * 0.5 + 0.004), cy + sy * (dy * 0.5 + 0.004), h * 0.5 + 0.04, 0.038, 0.038, h - 0.14, C.brass);
      }
    }
    // Panneaux moulurés biseautés sur les grandes faces (span >= 1,2 m), sobre sur les petits côtés
    const boxFaces: readonly [number, number, number, number][] = [
      [0, -1, dx, dy * 0.5], [0, 1, dx, dy * 0.5], [-1, 0, dy, dx * 0.5], [1, 0, dy, dx * 0.5],
    ];
    for (const [nx, ny, span, halfD] of boxFaces) {
      if (span < 1.2) continue;
      core.chamferH(cx, cy, nx, ny, -span * 0.5, span * 0.5, h - 0.09, h - 0.04, halfD + 0.004, halfD + 0.024, 0.007, C.walnutLit);
      core.chamferH(cx, cy, nx, ny, -span * 0.5, span * 0.5, h - 0.115, h - 0.09, halfD + 0.004, halfD + 0.018, 0.005, C.brass);
      if (isTall) {
        core.chamferH(cx, cy, nx, ny, -span * 0.5, span * 0.5, 0.86, 0.92, halfD + 0.004, halfD + 0.022, 0.006, C.walnutLit);
      }
      const cols = Math.max(1, Math.round(span / 1.15));
      const cw = (span - 0.10) / cols;
      for (let k = 0; k < cols; k++) {
        const u0 = -(span - 0.10) * 0.5 + k * cw + 0.05;
        const u1 = u0 + cw - 0.10;
        if (u1 - u0 < 0.25) continue;
        if (k > 0) {
          const us = -(span - 0.10) * 0.5 + k * cw;
          core.chamferV(cx, cy, nx, ny, us - 0.03, us + 0.03, 0.16, h - 0.11, halfD + 0.004, halfD + 0.022, 0.006, C.walnut);
        }
        const tiers: readonly [number, number, number][] = isTall
          ? [[0.20, 0.82, C.walnutPanel], [0.96, h - 0.16, C.velvet]]
          : [[0.19, h - 0.15, C.walnutPanel]];
        for (const [za, zb, fill] of tiers) {
          const rx = -ny, ry = nx;
          const pt = (u: number, z: number, out: number): [number, number, number] => tx(cx + rx * u + nx * out, cy + ry * u + ny * out, z);
          if (isTall) {
            rich.chamferH(cx, cy, nx, ny, u0, u1, za, za + 0.035, halfD + 0.004, halfD + 0.021, 0.006, C.walnutLit);
            rich.chamferH(cx, cy, nx, ny, u0, u1, zb - 0.035, zb, halfD + 0.004, halfD + 0.021, 0.006, C.walnutLit);
            rich.quad(pt(u0, za + 0.035, halfD + 0.020), pt(u0 + 0.035, za + 0.035, halfD + 0.020), pt(u0 + 0.035, zb - 0.035, halfD + 0.020), pt(u0, zb - 0.035, halfD + 0.020), C.walnutLit);
            rich.quad(pt(u1 - 0.035, za + 0.035, halfD + 0.020), pt(u1, za + 0.035, halfD + 0.020), pt(u1, zb - 0.035, halfD + 0.020), pt(u1 - 0.035, zb - 0.035, halfD + 0.020), C.walnutLit);
          } else {
            // Cadre mouluré léger (8 tris/panneau) sur les bacs bas
            rich.quad(pt(u0, za, halfD + 0.018), pt(u1, za, halfD + 0.018), pt(u1, za + 0.032, halfD + 0.018), pt(u0, za + 0.032, halfD + 0.018), C.walnutLit);
            rich.quad(pt(u0, zb - 0.032, halfD + 0.018), pt(u1, zb - 0.032, halfD + 0.018), pt(u1, zb, halfD + 0.018), pt(u0, zb, halfD + 0.018), C.walnutLit);
            rich.quad(pt(u0, za + 0.032, halfD + 0.018), pt(u0 + 0.032, za + 0.032, halfD + 0.018), pt(u0 + 0.032, zb - 0.032, halfD + 0.018), pt(u0, zb - 0.032, halfD + 0.018), C.walnutLit);
            rich.quad(pt(u1 - 0.032, za + 0.032, halfD + 0.018), pt(u1, za + 0.032, halfD + 0.018), pt(u1, zb - 0.032, halfD + 0.018), pt(u1 - 0.032, zb - 0.032, halfD + 0.018), C.walnutLit);
          }
          core.quad(pt(u0 + 0.03, za + 0.03, halfD + 0.006), pt(u1 - 0.03, za + 0.03, halfD + 0.006), pt(u1 - 0.03, zb - 0.03, halfD + 0.006), pt(u0 + 0.03, zb - 0.03, halfD + 0.006), fill);
        }
      }
    }
    if (withUrns) {
      const alongX = dx > dy;
      for (const s of [-0.32, 0.32]) {
        const px = alongX ? cx + s * dx : cx;
        const py = alongX ? cy : cy + s * dy;
        rich.cyl(px, py, h + 0.11, 0.07, 0.11, 0.18, 8, C.emerald);
        rich.cyl(px, py, h + 0.21, 0.11, 0.08, 0.04, 8, C.gold);
      }
    }
  };

  const ilots: readonly [number, number, number, number][] = [
    [13.6, 15.8, 14.6, 19.6], [31.4, 15.6, 32.4, 19.4], [24.6, 26.0, 28.4, 26.9], [10.6, 33.2, 13.4, 34.1],
  ];
  for (const [x0, y0, x1, y1] of ilots) dressCabinet(x0, y0, x1, y1, 1.75, y0 < 28);

  // Habillage des 10 bacs bas (1,0 m) : plinthe en retrait, corniche, panneaux moulurés, terreau & pots visibles + vraies plantes 3 espèces
  const bacs: readonly [number, number, number, number][] = [
    [16.0, 11.4, 18.2, 11.9], [15.4, 22.6, 17.8, 23.1], [28.0, 11.5, 30.2, 12.0], [28.0, 23.8, 30.0, 24.3], [20.6, 25.2, 21.1, 27.0],
    [18.8, 5.4, 20.6, 6.0], [25.4, 5.4, 27.2, 6.0],
    [18.4, 32.6, 20.2, 33.4], [25.8, 32.6, 27.6, 33.4], [30.6, 32.4, 32.6, 33.1],
  ];
  bacs.forEach(([x0, y0, x1, y1], bi) => {
    if (neuve) return;
    dressCabinet(x0, y0, x1, y1, 1.0, false);
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5;
    const dx = x1 - x0, dy = y1 - y0;
    const rim = 0.065;
    // Lit de terreau sombre bien visible (quad haut = 2 tris) encadré par la margelle noyer (2 plats hauts = 4 tris)
    core.quad(tx(x0 + rim, y0 + rim, 1.032), tx(x1 - rim, y0 + rim, 1.032), tx(x1 - rim, y1 - rim, 1.032), tx(x0 + rim, y1 - rim, 1.032), 0x2b1e16);
    core.quad(tx(x0, y0, 1.036), tx(x1, y0, 1.036), tx(x1, y0 + rim, 1.036), tx(x0, y0 + rim, 1.036), C.walnut);
    core.quad(tx(x0, y1 - rim, 1.036), tx(x1, y1 - rim, 1.036), tx(x1, y1, 1.036), tx(x0, y1, 1.036), C.walnut);
    const alongX = dx > dy;
    const len = alongX ? dx : dy;
    const clumps = len > 2.0 ? 3 : 2;
    for (let k = 0; k < clumps; k++) {
      const u = -len * 0.34 + (clumps > 1 ? (len * 0.68 * k) / (clumps - 1) : 0);
      const off = ((k % 2) * 2 - 1) * 0.05;
      const fx = alongX ? cx + u : cx + off;
      const fy = alongX ? cy + off : cy + u;
      // Col de pot terre cuite rond visible dans le terreau (6 pans ouverts = 12 tris)
      for (let s = 0; s < 6; s++) {
        const a0 = (s / 6) * Math.PI * 2, a1 = ((s + 1) / 6) * Math.PI * 2;
        const rB = 0.072, rT = 0.088;
        core.quad(
          tx(fx + Math.cos(a0) * rB, fy + Math.sin(a0) * rB, 1.030),
          tx(fx + Math.cos(a1) * rB, fy + Math.sin(a1) * rB, 1.030),
          tx(fx + Math.cos(a1) * rT, fy + Math.sin(a1) * rT, 1.066),
          tx(fx + Math.cos(a0) * rT, fy + Math.sin(a0) * rT, 1.066),
          0x8c4a2e,
        );
      }
      const sp = ((bi + k) % 3) as 0 | 1 | 2;
      // Feuillage découpé 3 espèces (base au cran bas, dense au cran haut)
      core.planterSpecies(fx, fy, 1.055, sp, bi * 1.7 + k * 2.1, false);
      rich.planterSpecies(fx, fy, 1.055, sp, bi * 1.7 + k * 2.1 + 0.55, true);
    }
  });

  // Habillage des 8 tentures de balustrade du balcon (z = 3,6..4,6 m) : tringle laiton, galon doré en bas & plis verticaux velours
  const tentures: readonly [number, number, number, number][] = [
    [11.96, 9, 12.04, 14], [11.96, 17, 12.04, 22], [33.96, 13, 34.04, 18], [33.96, 21, 34.04, 26],
    [15, 7.96, 20, 8.04], [26, 7.96, 31, 8.04], [15, 27.96, 20, 28.04], [26, 27.96, 31, 28.04],
  ];
  if (!neuve) for (const [x0, y0, x1, y1] of tentures) {
    const alongX = x1 - x0 > y1 - y0;
    const len = alongX ? x1 - x0 : y1 - y0;
    const halfT = (alongX ? y1 - y0 : x1 - x0) * 0.5;
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5;
    core.box(cx, cy, 4.62, alongX ? len + 0.12 : 0.10, alongX ? 0.10 : len + 0.12, 0.045, C.brass);
    for (const s of [-1, 1]) {
      const ex = alongX ? cx + s * (len * 0.5 + 0.08) : cx;
      const ey = alongX ? cy : cy + s * (len * 0.5 + 0.08);
      core.ball(ex, ey, 4.62, 0.048, 6, C.gold);
    }
    const faces: readonly [number, number][] = alongX ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
    for (const [nx, ny] of faces) {
      core.chamferH(cx, cy, nx, ny, -len * 0.5, len * 0.5, 3.605, 3.66, halfT + 0.004, halfT + 0.022, 0.006, C.gold);
      rich.pleatedDrape(cx, cy, nx, ny, -len * 0.5, len * 0.5, 3.66, 4.59, halfT + 0.004, halfT + 0.022, 0.22, C.velvet, C.velvetDark);
    }
  }

  // =================================================================================================
  // 2. SALLE DES MACHINES — AILE OUEST (chariots jetons, sacs numérotés, tabouret renversé, câbles)
  // =================================================================================================

  // Cimaises laiton & plinthes découpées autour des portes et bouches d'aération (0751cd4)
  if (!neuve) {
    core.box(0.62, 18.0, 0.98, 0.05, 19.2, 0.06, C.brass);
    core.box(0.62, 18.0, 3.24, 0.07, 19.2, 0.1, C.walnut);
    core.box(11.83, 15.7, 0.98, 0.05, 2.6, 0.06, C.brass);
    core.box(11.83, 20.2, 0.98, 0.05, 3.4, 0.06, C.brass);
    core.box(2.9, 27.83, 0.98, 3.4, 0.05, 0.06, C.brass);
    core.box(10.85, 27.83, 0.98, 1.5, 0.05, 0.06, C.brass);
  }

  const bankYs = [12, 16.4, 20.8, 25] as const;
  bankYs.forEach((by, i) => {
    core.box(6.1, by, 1.36, 4.9, 0.08, 0.04, C.brass);
    for (const px of [3.8, 6.1, 8.4]) core.cyl(px, by, 1.33, 0.025, 0.025, 0.08, 6, C.brassDark);
    if (!neuve) {
      core.cyl(8.45, by, 1.68, 0.022, 0.022, 0.72, 6, C.brass);
      core.box(8.45, by, 2.06, 0.075, 0.48, 0.36, C.brass);
      core.box(8.45, by, 2.06, 0.095, 0.4, 0.28, C.emerald);
    }
    addGlow(1, i < 2 ? 6 : 7, C.warmBulb, C.offBulb, 0.6, () => {
      glow.box(6.1, by, 1.32, 4.6, 0.14, 0.025, C.warmBulb, 0, 0.6);
    });
    rich.cyl(4.4 + (i % 2) * 0.6, by, 1.37, 0.04, 0.055, 0.12, 8, C.steel);
    drinkGlass(rich, 7.2 - (i % 2) * 0.5, by, 1.3, false, C.bottleA);
    chipStack(rich, 5.4, by + 0.06, 1.3, 4, i % 2 ? C.chipR : C.gold);
    // Usure de passage devant chaque rangée + câbles d'alimentation au sol
    wear.quad(6.1, by - 0.85, 0.014, 4.4, 1.1, "U", 0, 0);
  });

  // Chariot bas de jetons + sacs numérotés près de l'extrémité des rangées + tabouret renversé !
  coinCart(core, wear, 9.2, 16.4, 0.12, 1, "S");
  coinSack(core, wear, 3.15, 20.8, 0, 1, "E");
  coinSack(core, wear, 3.18, 21.18, 0, 2, "E");
  knockedStool(core, 4.6, 14.3); // Tabouret renversé dans l'allée des machines
  wear.quad(5.1, 14.3, 0.015, 1.1, 1.1, "U", 1, 0, 0.4); // Jetons & cartes tombés à côté

  // Le dernier laisse la place à l'entrée de l'ouest.
  for (const wy of [11.5, 16.5, 23.6]) {
    frame(core, decals, 0.61, wy, 2.05, 1.25, 1.4, "E", wy === 16.5 ? 2 : 0, wy === 16.5 ? 0 : 1);
    sconce(core, glow, spans, 0.61, wy + 2.3, 2.15, "E", 1, wy < 18 ? 6 : 7);
    outlet(rich, 0.62, wy - 1.1, "E");
  }
  wear.quad(11.82, 19.2, 1.95, 1.1, 1.2, "W", 3, 0); // Trace de cadre sur mur est des machines
  frame(core, decals, 7.9, 8.16, 2.05, 1.5, 1.2, "N", 2, 0);
  frame(core, decals, 7.6, 27.84, 2.05, 1.4, 1.1, "S", 2, 1);
  wallSwitch(core, glow, spans, 11.84, 14.8, 1.35, "W", 1);

  frame(core, decals, 0.62, 26.4, 2.65, 0.9, 0.32, "E", 0, 3, C.emerald);
  addGlow(1, 8, C.exitGlow, C.exitOff, 0.85, () => {
    glow.box(0.68, 26.4, 2.88, 0.08, 0.52, 0.08, C.exitGlow, 0, 0.85);
  });
  for (const by of [14.2, 18.6, 23.0]) rich.box(6.1, by, 0.009, 1.4, 0.18, 0.016, C.steelDark);

  // =================================================================================================
  // 3. BAR & SALON — AILE EST (cimaises, tabouret renversé, usure comptoir, conduits disjoncteur)
  // =================================================================================================

  // Cimaises laiton & corniche découpées autour des bouches d'aération et du passe-plat (0751cd4)
  if (!neuve) {
    core.box(34.17, 15.6, 0.98, 0.05, 2.8, 0.06, C.brass);
    core.box(35.45, 27.83, 0.98, 1.9, 0.05, 0.06, C.brass);
    core.box(43.4, 27.83, 0.98, 2.8, 0.05, 0.06, C.brass);
    core.box(45.36, 23.8, 0.98, 0.05, 6.4, 0.06, C.brass);
  }
  outlet(rich, 34.17, 16.5, "E");
  outlet(rich, 45.38, 21.2, "W");

  if (!neuve) core.cyl(42.26, 18.0, 0.14, 0.022, 0.022, 11.4, 8, C.brass, 0, Math.PI / 2);
  core.box(42.75, 17.5, 1.13, 0.44, 0.26, 0.06, C.brassDark);
  core.cyl(42.75, 17.5, 1.36, 0.055, 0.045, 0.42, 8, C.brass);
  for (const dy of [-0.1, 0, 0.1]) {
    core.box(42.68, 17.5 + dy, 1.52, 0.14, 0.025, 0.03, C.brass);
    core.cyl(42.62, 17.5 + dy, 1.59, 0.016, 0.02, 0.12, 6, C.walnut);
  }
  core.box(42.85, 14.2, 1.32, 0.42, 0.56, 0.44, C.copper);
  core.box(42.66, 14.2, 1.42, 0.08, 0.46, 0.16, C.brass);
  core.cyl(42.85, 14.2, 1.62, 0.1, 0.08, 0.16, 10, C.brass);

  const barBottles: [number, number, number][] = [
    [42.92, 12.8, C.bottleG], [42.96, 13.05, C.bottleA], [42.88, 13.25, C.bottleR],
    [42.95, 15.6, C.bottleA], [42.9, 15.85, C.bottleG], [42.96, 16.05, C.bottleR],
    [42.94, 19.2, C.bottleG], [42.88, 19.48, C.bottleA], [42.96, 19.72, C.bottleR],
    [42.92, 21.8, C.bottleR], [42.95, 22.1, C.bottleG], [42.88, 22.35, C.bottleA],
  ];
  for (const [bx, by, bc] of barBottles) bottle(core, bx, by, 1.1, bc);
  champagneBucket(core, 42.75, 20.6, 1.1);
  core.cyl(42.72, 18.6, 1.21, 0.04, 0.032, 0.22, 8, C.silver);
  for (const [gx, gy, tall, liq] of [
    [42.58, 13.5, true, C.gold], [42.6, 16.4, false, C.bottleA], [42.56, 16.7, true, C.bottleR],
    [42.58, 18.2, false, C.bottleA], [42.62, 20.1, true, C.gold], [42.58, 22.9, false, C.bottleA],
  ] as const) {
    drinkGlass(rich, gx, gy, 1.1, tall, liq);
  }
  // Usures devant le comptoir + tabouret renversé & tache de verre renversé au bout sud du bar
  for (const wy of [14.5, 18.0, 21.5]) wear.quad(41.7, wy, 0.014, 1.4, 2.8, "U", 0, 0);
  knockedStool(core, 40.9, 12.6);
  wear.quad(41.5, 12.6, 0.015, 0.9, 0.9, "U", 3, 1);

  core.box(42.8, 17.5, 2.58, 0.56, 6.2, 0.05, C.brass);
  for (const ry of [14.8, 17.5, 20.2]) core.cyl(42.8, ry, 2.98, 0.018, 0.018, 0.8, 6, C.brassDark);
  addGlow(2, 9, C.warmBulb, C.offBulb, 0.85, () => {
    for (const ry of [15.4, 17.5, 19.6]) glow.ball(42.8, ry, 2.48, 0.075, 8, C.warmBulb, 0.85);
  });

  core.cyl(39.0, 19.6, 1.0, 0.06, 0.05, 0.3, 8, C.brass);
  core.cyl(39.0, 19.6, 1.16, 0.16, 0.09, 0.14, 10, C.emerald);
  addGlow(2, 10, C.warmBulb, C.offBulb, 0.85, () => {
    glow.ball(39.0, 19.6, 1.11, 0.055, 8, C.warmBulb, 0.85);
  });
  bottle(rich, 38.8, 19.05, 0.85, C.bottleA, 0.24);
  drinkGlass(rich, 39.18, 19.0, 0.85, false, C.bottleA);
  drinkGlass(rich, 38.85, 20.15, 0.85, true, C.gold);
  chipStack(rich, 39.2, 20.05, 0.85, 4, C.chipR);

  // Arrière-bar mural Art déco sur la face ouest du panneau bar (x = 45.05, y = 12.7..20.3) : étagères rétroéclairées & bouteilles
  for (const sz of [1.38, 1.84, 2.3]) {
    core.box(44.92, 16.5, sz, 0.24, 7.1, 0.045, C.walnut);
    core.box(44.8, 16.5, sz, 0.025, 7.1, 0.045, C.brass);
  }
  core.box(44.9, 16.5, 2.76, 0.28, 7.3, 0.08, C.brass);
  for (const py of [13.0, 15.35, 17.65, 20.0]) core.box(44.92, py, 2.06, 0.22, 0.08, 1.42, C.walnutLit);
  addGlow(2, 9, C.warmBulb, C.offBulb, 0.72, () => {
    for (const sz of [1.79, 2.25, 2.7]) glow.box(45.02, 16.5, sz, 0.03, 6.8, 0.035, C.warmBulb, 0, 0.72);
  });
  const backCols = [C.bottleG, C.bottleA, C.bottleR, C.gold];
  for (const sz of [1.4, 1.86, 2.32]) {
    for (let k = 0; k < 12; k++) {
      const by = 13.3 + k * 0.58;
      if (Math.abs(by - 15.35) < 0.2 || Math.abs(by - 17.65) < 0.2) continue;
      bottle(core, 44.91, by, sz, backCols[(k + Math.round(sz * 3)) % backCols.length]!, 0.29);
      if (k % 2 === 0) drinkGlass(rich, 44.87, by + 0.16, sz, true, C.gold);
    }
  }

  frame(core, decals, 45.38, 22.4, 2.05, 1.35, 1.45, "W", 1, 0);
  frame(core, decals, 38.35, 8.16, 2.05, 1.3, 1.1, "N", 3, 1);
  frame(core, decals, 38.85, 27.84, 2.05, 1.4, 1.2, "S", 0, 1);
  wear.quad(36.2, 27.83, 1.95, 1.1, 1.2, "S", 3, 0); // Trace de cadre sur mur nord du bar
  sconce(core, glow, spans, 34.16, 18.85, 2.2, "E", 2, 10);
  sconce(core, glow, spans, 45.38, 24.4, 2.15, "W", 2, 9);
  wallSwitch(core, glow, spans, 34.16, 15.1, 1.35, "E", 2);

  // Conduits électriques & signalétique vers le disjoncteur (34.17, 26.6, z=1..1.9)
  for (const dy of [-0.14, 0, 0.14]) core.cyl(34.2, 26.6 + dy, 2.68, 0.022, 0.022, 1.42, 6, C.steel);
  core.box(34.26, 25.0, 3.22, 0.14, 5.4, 0.06, C.steelDark);
  core.box(34.2, 26.6, 2.04, 0.1, 0.56, 0.08, C.steel);
  frame(core, decals, 34.17, 25.85, 2.15, 0.42, 0.42, "E", 2, 2, C.steelDark);

  frame(core, decals, 45.38, 26.2, 2.65, 0.9, 0.32, "W", 0, 3, C.emerald);
  addGlow(2, 11, C.exitGlow, C.exitOff, 0.85, () => {
    glow.box(45.32, 26.2, 2.88, 0.08, 0.52, 0.08, C.exitGlow, 0, 0.85);
  });

  // =================================================================================================
  // 4. BALCON SUPÉRIEUR VIP (z = 3.6)
  // =================================================================================================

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

  frame(core, decals, 23.0, 0.62, 5.45, 1.8, 1.1, "N", 0, 2);
  frame(core, decals, 11.2, 0.62, 5.45, 1.25, 1.4, "N", 0, 1);
  frame(core, decals, 35.0, 0.62, 5.45, 1.25, 1.4, "N", 1, 1);
  frame(core, decals, 0.62, 16.0, 5.45, 1.35, 1.45, "E", 0, 1);
  frame(core, decals, 45.38, 18.6, 5.45, 1.35, 1.45, "W", 1, 1);
  frame(core, decals, 23.7, 30.94, 5.45, 1.6, 1.15, "S", 0, 2);
  if (!neuve) for (const [cx, cy] of [[6.2, 11.88], [6.2, 19.88], [40.0, 15.88], [40.0, 22.88]] as const) {
    core.box(cx, cy, 4.9, 3.6, 0.04, 0.06, C.brass);
    core.box(cx, cy, 5.72, 4.2, 0.06, 0.08, C.brass);
  }
  for (const sx of [20.5, 21.8, 25.6, 26.9]) rich.box(sx, 29.95, 4.14, 0.38, 0.2, 0.34, C.gold, 0.12);
  for (const [sx, sy, face, lIdx] of [[0.62, 13.8, "E", 12], [0.62, 18.2, "E", 12], [45.38, 14.0, "W", 13], [45.38, 21.0, "W", 13], [17.5, 30.94, "S", 15], [29.5, 30.94, "S", 15]] as const) {
    sconce(core, glow, spans, sx, sy, 5.55, face, 3, lIdx);
  }
  wallSwitch(core, glow, spans, 13.2, 30.94, 4.95, "S", 3);

  // =================================================================================================
  // 5. HALL D'ENTRÉE (y = 0.6..8, Grande zone)
  // =================================================================================================

  decals.quad(23.0, 6.9, 0.016, 3.4, 1.5, "U", 1, 3);
  if (!neuve) decals.quad(23.0, 1.6, 0.016, 3.2, 1.4, "U", 1, 3);
  // Le nouveau modèle a ses boiseries, ses comptoirs garnis et sa vasque ; il reste au code la lueur des lampes, les tableaux et les sorties.
  if (!neuve) {
    // Cimaises laiton d'entrée découpées autour des cloisons (12,9 et 32,94) et bouches d'aération (9,75 ; 17,25 ; 36,75)
    core.box(7.85, 7.83, 0.98, 2.1, 0.05, 0.06, C.brass);
    core.box(11.6, 7.83, 0.98, 2.0, 0.05, 0.06, C.brass);
    core.box(14.9, 7.83, 0.98, 3.0, 0.05, 0.06, C.brass);
    core.box(18.85, 7.83, 0.98, 1.5, 0.05, 0.06, C.brass);
    core.box(29.5, 7.83, 0.98, 6.2, 0.05, 0.06, C.brass);
    core.box(34.65, 7.83, 0.98, 2.5, 0.05, 0.06, C.brass);
    core.box(38.4, 7.83, 0.98, 1.6, 0.05, 0.06, C.brass);
  }
  for (const rx of [16.0, 30.0]) {
    if (!neuve) {
      core.box(rx - 0.85, 3.0, 1.13, 0.42, 0.32, 0.05, C.walnut);
      core.box(rx - 0.85, 3.0, 1.16, 0.36, 0.26, 0.015, C.card);
      core.cyl(rx + 0.15, 2.85, 1.14, 0.06, 0.045, 0.07, 10, C.brass);
      core.cyl(rx + 1.05, 3.05, 1.26, 0.055, 0.045, 0.32, 8, C.brass);
      core.cyl(rx + 1.05, 3.05, 1.44, 0.15, 0.09, 0.14, 10, C.emerald);
    }
    addGlow(4, 16, C.warmBulb, C.offBulb, 0.8, () => {
      glow.ball(rx + 1.05, 3.05, 1.39, 0.05, 8, C.warmBulb, 0.8);
    });
    wear.quad(rx, 4.0, 0.014, 2.8, 1.2, "U", 0, 0);
  }
  frame(core, decals, 15.8, 7.84, 2.0, 1.3, 1.45, "S", 0, 0);
  frame(core, decals, 30.2, 7.84, 2.0, 1.3, 1.45, "S", 0, 1);
  if (!neuve) {
    frame(core, decals, 23.0, 0.62, 2.15, 1.1, 1.1, "N", 3, 0, C.gold);
    for (const py of [3.62, 4.98]) core.box(23.0, py, 0.59, 2.04, 0.05, 0.05, C.brass);
    for (const px of [22.02, 23.98]) core.box(px, 4.3, 0.59, 0.05, 1.44, 0.05, C.brass);
  }
  for (const [ex, lIdx] of [[9.4, 17], [36.8, 18]] as const) {
    frame(core, decals, ex, 0.62, 2.65, 0.9, 0.32, "N", 0, 3, C.emerald);
    addGlow(4, lIdx, C.exitGlow, C.exitOff, 0.85, () => {
      glow.box(ex, 0.68, 2.88, 0.52, 0.08, 0.08, C.exitGlow, 0, 0.85);
    });
  }
  wallSwitch(core, glow, spans, 19.4, 7.84, 1.35, "S", 4);

  // =================================================================================================
  // 6. COULISSES & COFFRE (casiers, planning rondes, chariots & sacs numérotés, moniteurs, humidité)
  // =================================================================================================

  core.cyl(23.0, 28.45, 3.16, 0.045, 0.045, 44.0, 8, C.copper, 0, 0, Math.PI / 2);
  core.cyl(23.0, 28.62, 3.16, 0.032, 0.032, 44.0, 8, C.steel, 0, 0, Math.PI / 2);
  core.box(23.0, 30.55, 3.22, 44.0, 0.22, 0.05, C.steelDark);
  for (let x = 3; x <= 43; x += 4.5) core.box(x, 28.54, 3.22, 0.08, 0.34, 0.16, C.steelDark);
  // Volants de vannes rouges sur les tuyaux de coulisse
  for (const vx of [10.0, 24.5, 38.0]) core.cyl(vx, 28.45, 3.04, 0.09, 0.09, 0.03, 10, C.redLed);

  if (!neuve) {
    doorFrameX(core, 7, 8.6, 31, 0, 2.4);
    doorFrameX(core, 22, 24, 31, 0, 2.4);
    doorFrameX(core, 36, 37.6, 31, 0, 2.4);
  }

  // Casiers vestiaires & planning mural décalés hors des 4 chicanes du couloir de service (x = 11.4, 17.8, 27.8, 34.6)
  lockerBank(core, 16.5, 28.16, "N");
  lockerBank(core, 29.4, 28.16, "N");
  frame(core, decals, 15.8, 30.84, 1.85, 1.4, 1.0, "S", 1, 2, C.steel); // Planning rondes
  frame(core, decals, 29.4, 30.84, 1.85, 1.4, 1.0, "S", 1, 2, C.steel);
  frame(core, decals, 25.0, 30.84, 2.0, 0.9, 0.72, "S", 3, 2, C.steelDark);
  for (const vx of [10.4, 20.5, 33.5, 42.0]) {
    // Ni fausse bouche au mur, ni fausse trappe au sol : une grille dessinée se prend pour un passage.
    wear.quad(vx, 30.83, 0.55, 1.3, 1.0, "S", 2, 0); // Taches d'humidité coulisse
  }
  for (const ax of [15.5, 30.5]) core.box(ax, 28.2, 1.42, 0.14, 0.08, 0.18, C.redLed);
  outlet(rich, 19.6, 30.84, "S");
  // Sacs de jetons en attente près de la porte du coffre (hors du passage 22..24)
  coinSack(core, wear, 20.5, 30.45, 0, 0, "S");
  coinSack(core, wear, 20.85, 30.45, 0, 1, "S");
  wallSwitch(core, glow, spans, 21.4, 30.84, 1.35, "S", 5);

  // Salle du coffre (y = 31..39.4) : zébra, renforts acier, chariot & sacs dégagés de la cloison (y=37) et de la grille (17, 38.25)
  if (!neuve) for (let k = 0; k < 8; k++) decals.quad(18.35 + k * 1.32, 34.45, 0.014, 1.32, 0.48, "U", 2, 3);
  if (!neuve) for (const px of [19.4, 26.6]) core.box(px, 39.32, 1.7, 0.28, 0.14, 3.3, C.steelDark);
  if (!neuve) core.box(23.0, 39.32, 3.15, 7.6, 0.16, 0.24, C.steelDark);
  frame(core, decals, 18.2, 39.35, 2.0, 0.95, 0.8, "S", 3, 2, C.steelDark);
  frame(core, decals, 27.8, 39.35, 2.0, 0.95, 0.8, "S", 3, 2, C.steelDark);
  wear.quad(23.0, 35.8, 0.015, 2.4, 1.4, "U", 0, 0);
  // Chariot de jetons & sacs numérotés à distance de la nouvelle cible (23 ; 37), des paravents et de la grille (17 ; 38,25)
  coinCart(core, wear, 27.8, 36.2, -0.25, 2, "S");
  coinSack(core, wear, 19.6, 38.95, 0, 0, "S");
  coinSack(core, wear, 20.0, 38.95, 0, 2, "S");
  // Console murale double écran de vidéosurveillance à l'entrée ouest du coffre (17.35, 32.8)
  core.box(17.36, 32.8, 1.48, 0.24, 1.1, 0.56, C.steelDark);
  addGlow(5, 21, C.screenG, C.steelDark, 0.9, () => {
    glow.box(17.49, 32.55, 1.5, 0.02, 0.42, 0.34, C.screenG, 0, 0.9);
    glow.box(17.49, 33.05, 1.5, 0.02, 0.42, 0.34, C.warmBulb, 0, 0.75);
  });

  // Lingots, coffrets & classeurs sur les étagères des réserves
  for (let k = 0; k < 5; k++) core.box(32.5 + k * 0.24, 35.4, 1.05, 0.16, 0.3, 0.09, C.gold);
  for (let k = 0; k < 3; k++) core.box(32.7 + k * 0.24, 35.4, 1.14, 0.16, 0.3, 0.09, C.gold);
  core.box(34.6, 35.5, 1.14, 0.56, 0.4, 0.28, C.steel);
  for (let k = 0; k < 6; k++) {
    rich.box(38.5, 33.4 + k * 0.52, 1.16, 0.36, 0.12, 0.32, k % 2 ? C.velvet : C.emerald);
    rich.box(38.5, 33.58 + k * 0.52, 1.14, 0.36, 0.12, 0.28, C.walnutLit);
  }
  for (const bx of [4.8, 6.2, 7.6, 8.5]) rich.box(bx, 35.0, 2.16, 0.52, 0.42, 0.32, C.cream);

  // =================================================================================================
  // 7. ANIMATIONS LÉGÈRES (cran haut/moyen uniquement, coupées si réduire les animations)
  // =================================================================================================

  const live = new THREE.Group();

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
  const scrGeo = scrDecal.build();
  scrGeo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), 2));
  const scrMat = new THREE.MeshBasicMaterial({ map: scrTex });
  const scrMesh = new THREE.Mesh(scrGeo, scrMat);
  live.add(scrMesh);

  const steamGeo = new THREE.SphereGeometry(0.055, 6, 5);
  const steamMat = new THREE.MeshBasicMaterial({ color: 0xf4ead8, transparent: true, opacity: 0.24, depthWrite: false });
  const steamMesh = new THREE.InstancedMesh(steamGeo, steamMat, 4);
  live.add(steamMesh);

  // Un pan par salle : on ne dessine que celles qu'on voit.
  const room = (x: number, y: number, z: number): number => (z > 3.5 ? 5 : y < 8 || y > 28 ? 0 : x < 12 ? 2 : x > 34 ? 3 : 4);
  const coreMesh = new THREE.Group().add(...split(core.build(), room).map((g) => new THREE.Mesh(g, material)));
  const richMesh = new THREE.Group().add(...split(rich.build(), room).map((g) => new THREE.Mesh(g, material)));

  const glowGeo = glow.build();
  const glowMesh = new THREE.Mesh(glowGeo, material);

  const atlasTex = makeCasinoAtlas();
  const decalGeo = decals.build();
  const decalMat = new THREE.MeshLambertMaterial({ map: atlasTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const decalMesh = new THREE.Mesh(decalGeo, decalMat);
  decalMesh.receiveShadow = true;

  const wearTex = makeCasinoWearAtlas();
  const wearGeo = wear.build();
  const wearMat = new THREE.MeshLambertMaterial({ map: wearTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const wearMesh = new THREE.Mesh(wearGeo, wearMat);
  wearMesh.receiveShadow = true;

  const group = new THREE.Group();
  group.name = "details-casino";
  group.add(coreMesh, decalMesh, wearMesh, glowMesh, richMesh, live);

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
      const step = Math.floor(elapsed / 3.5);
      if (step !== lastStep) {
        lastStep = step;
        drawScreen(step);
      }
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
