import * as THREE from "three";
import { MAX_LEVEL, TILES } from "@tripot/shared";
import { ease, lerp, span } from "../../common/three/ease.js";
import { assemble, paint, rod } from "../../common/three/shapes.js";
import { dressMaterial } from "../../common/models/material.js";
import { canvasTexture, makeCanvas } from "../../common/three/textures.js";
import { buildingGeometries, estateGeometry, gardenGeometry } from "./buildings.js";
import { EMBLEMS } from "./emblems.js";
import { GROUND, PEBBLE, SPOTS, lotOffset } from "./layout.js";
import { collarGeometry, pebbleAtlas, pebbleGeometry } from "./pebbles.js";
import { makePlace, type Place } from "./places.js";
import { crate } from "./props.js";

/*
 * Tout ce qui raconte l'état des cases : dalles, anneau et signe du propriétaire, niveau bâti, gage,
 * petits lieux. Une famille d'objets = un seul appel de rendu, quel que soit l'avancement de la partie.
 */

/** Hauteur de repos d'une dalle encastrée dans le chemin, et d'un bien en gage, enfoncé. */
const SET = GROUND - 0.05;
const SUNK = GROUND - 0.14;
const BUILT = 1.28;
/** Sol des parcelles : le même ton que le quartier. */
const GARDEN = [0xb5a062, 0xa9613c, 0xf0dcb0, 0x8f4230, 0xcbbba2, 0xe2c28e, 0xf0d6a2];

export interface Owner {
  color: number;
  /** Rang du joueur à la table : donne son signe. */
  sign: number;
  /** À celui qui regarde : sa médaille est cerclée d'ivoire. */
  mine?: boolean;
}

interface TileState {
  owner: Owner | null;
  pledged: boolean;
  level: number;
  /** Hauteur ajoutée par une animation, et par le survol. */
  bump: number;
  lift: number;
  glow: number;
  /** Prise de possession, de 0 (rien n'est encore posé) à 1 (anneau, médaille et drapeau en place). */
  claim: number;
  /** Panneau de gage planté, de 0 à 1. */
  board: number;
}

/** Rang de chaque marque dans le lot d'une case : médaille, signe, quatre points, drapeau. */
const MEDAL = 0;
const SIGN = 1;
const PIP = 2;
const FLAG = 6;
const RIM = 7;
const MARKS = 8;

const PAINT = new Set(["position", "normal", "color", "glow"]);
/** Mêmes attributs pour tous les volumes d'un lot, sinon il ne se construit pas : un modèle en porte d'autres, pour d'autres jeux. */
export function plainPaint(g: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const name of Object.keys(g.attributes)) if (!PAINT.has(name)) g.deleteAttribute(name);
  if (!g.attributes.glow) g.setAttribute("glow", new THREE.BufferAttribute(new Float32Array(g.attributes.position!.count), 1));
  return g;
}

/** Un modèle par étage : l'atelier en fournit quatre, le quatrième étage se compose avec les siens. */
const withEstate = (m: THREE.BufferGeometry[]): THREE.BufferGeometry[] => [m[0]!, m[1]!, m[2]!, estateGeometry(m), m[3]!];

const OWNER = new THREE.Color();
const RIMMED = new THREE.Matrix4();
const RIM_SCALE = new THREE.Vector3(1.32, 1, 1.32);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

export class TileSet {
  readonly group = new THREE.Group();
  readonly lots = SPOTS.map((s, i) => ({ x: s.x + lotOffset(i).x, z: s.y + lotOffset(i).z }));
  private readonly states: TileState[] = SPOTS.map(() => ({ owner: null, pledged: false, level: 0, bump: 0, lift: 0, glow: 0, claim: 1, board: 1 }));
  private readonly rest = new Float32Array(SPOTS.length).fill(SET);
  private readonly pebbles: THREE.BatchedMesh;
  private readonly collars: THREE.BatchedMesh;
  private readonly works: THREE.BatchedMesh;
  private readonly levels: number[];
  private readonly built = new Map<number, number>();
  private readonly places = new Map<number, { place: Place; part: number }>();
  /** Toutes les marques de propriété, en un seul lot. */
  private readonly marks: THREE.BatchedMesh;
  private readonly signs: number[];
  private readonly boards: THREE.InstancedMesh;
  private readonly plots = new Map<number, { mesh: THREE.InstancedMesh; k: number; base: THREE.Color; tribe: boolean }>();
  private readonly o = new THREE.Object3D();
  private readonly part = new THREE.Object3D();
  /** Vrai quand un objet posé a changé de place : son ombre est à refaire. */
  touched = false;
  private readonly c = new THREE.Color();

  constructor(anisotropy: number, models?: THREE.BufferGeometry[]) {
    const n = SPOTS.length;
    const batch = (geos: THREE.BufferGeometry[], instances: number, material: THREE.Material): [THREE.BatchedMesh, number[]] => {
      const size = (f: (g: THREE.BufferGeometry) => number) => geos.reduce((a, g) => a + f(g), 0);
      const m = new THREE.BatchedMesh(instances, size((g) => g.attributes.position!.count), size((g) => g.index?.count ?? 0) || undefined, material);
      const ids = geos.map((g) => m.addGeometry(g));
      for (const g of geos) g.dispose();
      m.sortObjects = false;
      // Le plateau est presque toujours entier à l'écran : trier case par case coûterait plus que ça ne rapporte.
      m.perObjectFrustumCulled = false;
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
      return [m, ids];
    };

    const [pebbles, tops] = batch(SPOTS.map((_, i) => pebbleGeometry(i)), n, new THREE.MeshPhysicalMaterial({ map: pebbleAtlas(anisotropy), roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.22 }));
    const [collars, rings] = batch(SPOTS.map((_, i) => collarGeometry(i)), n, new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 }));
    this.pebbles = pebbles;
    this.collars = collars;
    tops.forEach((id) => pebbles.addInstance(id));
    rings.forEach((id) => collars.addInstance(id));

    // Bâtiments et petits lieux partagent la même peinture : un seul lot.
    const painted = dressMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
    // Légèrement de trois quarts : la façade reste lisible depuis la vue d'ensemble.
    const levels = withEstate(models?.length === 4 ? models.map((g) => g.toNonIndexed()) : buildingGeometries()).map((g) => g.rotateY(0.35));
    const spots = SPOTS.map((_, i) => makePlace(i));
    const geos = [...levels, ...spots.flatMap((p) => (p ? [p.body, p.part] : []))].map(plainPaint);
    const [works, ids] = batch(geos, n * 2, painted);
    this.works = works;
    this.levels = [-1, ...ids.slice(0, levels.length)];
    let next = levels.length;
    spots.forEach((place, i) => {
      if (place) {
        const body = works.addInstance(ids[next++]!);
        const part = works.addInstance(ids[next++]!);
        works.setMatrixAt(body, this.lotMatrix(i));
        this.places.set(i, { place, part });
        this.pose(i, 0);
      } else {
        const id = works.addInstance(this.levels[1]!);
        works.setVisibleAt(id, false);
        this.built.set(i, id);
      }
    });

    // Parcelles. Achetées, elles prennent la couleur du propriétaire : ses maisons se repèrent d'un coup d'œil,
    // sans se confondre avec le décor. Une tribu n'en a une qu'achetée.
    const lands = TILES.filter((t) => t.price !== undefined).map((t) => t.i);
    const gardens = this.instances(gardenGeometry(), painted.clone(), lands.length);
    lands.forEach((i, k) => {
      const { x, z } = this.lots[i]!;
      const tribe = TILES[i]!.kind === "tribe";
      const base = new THREE.Color(GARDEN[TILES[i]!.region ?? 0]!);
      gardens.setMatrixAt(k, tribe ? HIDDEN : new THREE.Matrix4().makeTranslation(x, 0, z));
      gardens.setColorAt(k, base);
      this.plots.set(i, { mesh: gardens, k, base, tribe });
    });

    const plain = (g: THREE.BufferGeometry, color: number) => paint(g, color);
    const emblems = EMBLEMS.map(({ points }) => plain(new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x * 0.12, -y * 0.12)))).rotateX(-Math.PI / 2).translate(0, 0.0185, 0), 0x2a1b2c));
    const [marks, kinds] = batch(
      [plain(rod(0.185, 0.035, 20), 0xffffff), plain(rod(0.05, 0.05, 9, 0.034), 0xfffaf0), assemble([paint(rod(0.014, 0.57, 6), 0x4a2f27, [0, 0.285, 0]), paint(crate(0.3, 0.19, 0.014), 0xffffff, [0.155, 0.46, 0])]), ...emblems],
      n * MARKS,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48 }),
    );
    this.marks = marks;
    this.signs = kinds.slice(3);
    for (let i = 0; i < n; i++)
      for (let k = 0; k < MARKS; k++) marks.setVisibleAt(marks.addInstance(kinds[k === MEDAL || k === RIM ? 0 : k === FLAG ? 2 : k === SIGN ? 3 : 1]!), false);
    this.boards = this.instances(...board(), n);
    for (let i = 0; i < n; i++) this.refresh(i);
  }

  /** Cran bas : seuls les bâtiments et les petits lieux portent encore une ombre. */
  detail(low: boolean): void {
    for (const m of this.group.children as THREE.Mesh[]) m.castShadow = !low || m === this.works;
  }

  private instances(geo: THREE.BufferGeometry, material: THREE.Material, count: number): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(geo, material, count);
    m.frustumCulled = false;
    m.castShadow = m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  private lotMatrix(i: number, sx = 1, sy = 1, turn = 0): THREE.Matrix4 {
    const { x, z } = this.lots[i]!;
    this.o.position.set(x, GROUND + 0.012, z);
    this.o.rotation.set(0, turn, 0);
    this.o.scale.set(sx, sy, sx);
    this.o.updateMatrix();
    return this.o.matrix;
  }

  /** Hauteur du dessus d'une dalle au repos : là où se posent les pions. */
  topOf(i: number): number {
    return this.rest[i]! + PEBBLE.top;
  }

  /** Le lot des bâtiments et des petits lieux : ses ombres ne bougent que pendant un chantier. */
  get buildings(): THREE.Object3D {
    return this.works;
  }

  /** Centre de la parcelle, au sol. */
  lotAt(i: number, to: THREE.Vector3): THREE.Vector3 {
    return to.set(this.lots[i]!.x, GROUND + 0.012, this.lots[i]!.z);
  }

  ownerOf(i: number): Owner | null {
    return this.states[i]!.owner;
  }

  pledged(i: number): boolean {
    return this.states[i]!.pledged;
  }

  levelOf(i: number): number {
    return this.states[i]!.level;
  }

  /** Pose tout ce qui repose sur la dalle i. */
  private refresh(i: number): void {
    const t = this.states[i]!;
    const s = SPOTS[i]!;
    const y = this.rest[i]! + t.bump + t.lift;
    const o = this.o;
    const at = (x: number, h: number, z: number, scale = 1, tilt = 0) => {
      o.position.set(x, h, z);
      o.rotation.set(tilt, 0, 0);
      o.scale.setScalar(scale);
      o.updateMatrix();
      return o.matrix;
    };
    this.pebbles.setMatrixAt(i, at(s.x, y, s.y));
    this.pebbles.setColorAt(i, this.c.set(t.pledged ? 0xb8adb8 : 0xffffff).multiplyScalar(1 + t.glow));
    this.collars.setVisibleAt(i, !!t.owner);
    const c = t.claim;
    if (t.owner) {
      // Même enfoncée, une dalle en gage garde l'anneau de son propriétaire. À la prise, il descend et se pose.
      const drop = 1 - ease.drop(span(c, 0, 0.62));
      at(s.x, Math.max(y + 0.075, GROUND + 0.02) + drop * 0.95, s.y);
      const wide = 1 + drop * 0.16;
      o.scale.set(wide, 1, wide);
      o.updateMatrix();
      this.collars.setMatrixAt(i, o.matrix);
      this.collars.setColorAt(i, this.c.set(t.owner.color));
    }
    const { marks } = this;
    const show = (k: number, m: THREE.Matrix4 | null, color?: number) => {
      const id = i * MARKS + k;
      marks.setVisibleAt(id, !!m);
      if (!m) return;
      marks.setMatrixAt(id, m);
      if (color !== undefined) marks.setColorAt(id, this.c.set(color));
    };
    // La médaille se pose en tournant une fois sur elle-même, juste après l'anneau.
    const m = span(c, 0.4, 0.85);
    const medal = t.owner && m > 0 ? at(s.x - 0.42, y + PEBBLE.top + 0.045 + Math.sin(m * Math.PI) * 0.3, s.y - 0.33, 0.4 + 0.6 * ease.outBack(m), 0.3 + (1 - ease.out(m)) * Math.PI * 2) : null;
    show(MEDAL, medal, t.owner?.color);
    // Plus large et un peu dessous : un liseré clair, sur mes terrains seulement.
    if (medal && t.owner?.mine) RIMMED.copy(medal).scale(RIM_SCALE).elements[13]! -= 0.012;
    show(RIM, medal && t.owner?.mine ? RIMMED : null, 0xfff3dc);
    if (t.owner) marks.setGeometryIdAt(i * MARKS + SIGN, this.signs[t.owner.sign % this.signs.length]!);
    show(SIGN, medal);
    // Un point par maison ; pour l'hôtel, les quatre se touchent et font une barre.
    const gap = t.level === MAX_LEVEL ? 0.052 : 0.115;
    for (let k = 0; k < 4; k++) show(PIP + k, k < t.level ? at(s.x + 0.1 + (k - 1.5) * gap, y + PEBBLE.top + 0.012, s.y - 0.37) : null);
    const lot = this.lots[i]!;
    // Le drapeau sort de terre et dépasse un peu avant de se caler.
    const f = ease.outBack(span(c, 0.5, 1));
    show(FLAG, t.owner && c > 0.5 ? at(lot.x - 0.27, GROUND - (1 - f) * 0.57, lot.z - 0.22) : null, t.owner?.color);
    const plot = this.plots.get(i);
    if (plot) {
      const taken = t.owner ? ease.inOutSine(span(c, 0.55, 1)) : 0;
      this.c.copy(plot.base);
      if (t.owner) this.c.lerp(OWNER.set(t.owner.color), taken * 0.9);
      plot.mesh.setColorAt(plot.k, this.c);
      plot.mesh.instanceColor!.needsUpdate = true;
      // Un peu plus grande une fois prise : elle dépasse tout autour de la maison.
      const wide = 1 + taken * 0.12;
      o.position.set(lot.x, 0, lot.z);
      o.rotation.set(0, 0, 0);
      o.scale.set(wide, 1, wide);
      o.updateMatrix();
      plot.mesh.setMatrixAt(plot.k, plot.tribe && !taken ? HIDDEN : o.matrix);
      plot.mesh.instanceMatrix.needsUpdate = true;
    }
    const b = t.pledged ? t.board : 0;
    this.boards.setMatrixAt(i, b > 0 ? at(lot.x + 0.02, GROUND + 0.17 + (1 - ease.drop(b)) * 0.7, lot.z + 0.16, Math.min(1, b * 5), -0.5) : HIDDEN);
    this.boards.instanceMatrix.needsUpdate = true;
  }

  /** Renvoie vrai si le gage a changé : la dalle doit alors descendre ou remonter. */
  setOwner(i: number, owner: Owner | null, pledged: boolean): boolean {
    const t = this.states[i]!;
    const moved = t.pledged !== pledged;
    if (!moved && t.owner?.color === owner?.color && t.owner?.sign === owner?.sign) return false;
    t.owner = owner;
    t.pledged = pledged;
    t.claim = t.board = 1;
    this.touched = true;
    this.refresh(i);
    return moved;
  }

  /** Avancée de la prise de possession (ou, à rebours, de la perte), k de 0 à 1. */
  claim(i: number, k: number): void {
    this.states[i]!.claim = k;
    this.touched = true;
    this.refresh(i);
  }

  /** Descente (ou remontée) d'un bien mis en gage, k de 0 à 1. */
  sink(i: number, k: number): void {
    const [from, to] = this.states[i]!.pledged ? [SET, SUNK] : [SUNK, SET];
    this.rest[i] = lerp(from, to, ease.inOutSine(span(k, 0, 0.7)));
    this.states[i]!.board = span(k, 0.3, 1);
    this.touched = true;
    this.refresh(i);
  }

  setLevel(i: number, level: number): void {
    const t = this.states[i]!;
    const id = this.built.get(i);
    if (id === undefined || t.level === level) return;
    t.level = level;
    this.touched = true;
    this.works.setVisibleAt(id, level > 0);
    if (level > 0) this.works.setGeometryIdAt(id, this.levels[level]!);
    this.shape(i, 1, 1, 0);
    this.refresh(i);
  }

  /** Déforme le bâtiment pendant un chantier ; `up` : hauteur au-dessus de sa parcelle. */
  shape(i: number, wide: number, tall: number, turn: number, up = 0): void {
    const id = this.built.get(i);
    if (id === undefined) return;
    const m = this.lotMatrix(i, BUILT * wide, BUILT * Math.max(0.02, tall), turn);
    m.elements[13]! += up;
    this.works.setMatrixAt(id, m);
  }

  /** Soubresaut d'une dalle. */
  bump(i: number, dy: number): void {
    this.states[i]!.bump = dy;
    this.refresh(i);
  }

  /** Lueur du survol et de la sélection : glisse vers son but. Rend vrai tant qu'elle n'y est pas. */
  warm(i: number, goal: number, f: number): boolean {
    const t = this.states[i]!;
    if (Math.abs(goal - t.glow) < 0.002) return false;
    t.glow += (goal - t.glow) * f;
    t.lift = t.glow * 0.3;
    this.refresh(i);
    return true;
  }

  hasPlace(i: number): boolean {
    return this.places.has(i);
  }

  /** Scène d'un petit lieu, k de 0 à 1. */
  pose(i: number, k: number): void {
    const p = this.places.get(i);
    if (!p) return;
    const { part } = this;
    part.position.setScalar(0);
    part.rotation.set(0, 0, 0);
    part.scale.setScalar(1);
    p.place.pose(part, k >= 1 ? 0 : k);
    part.updateMatrix();
    this.works.setMatrixAt(p.part, part.matrix.premultiply(this.lotMatrix(i)));
  }
}

/** Panneau « En gage » : planche claire, lettres rouges, planté sur la parcelle. La tranche prend le rouge du bord. */
function board(): [THREE.BufferGeometry, THREE.Material] {
  const [c, g] = makeCanvas(330, 120);
  g.fillStyle = "#9b2f3e";
  g.fillRect(0, 0, 330, 120);
  g.fillStyle = "#fbf1de";
  g.fillRect(12, 12, 306, 96);
  g.fillStyle = "#9b2f3e";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "800 70px 'Bricolage Grotesque Variable', sans-serif";
  g.fillText("En gage", 165, 64, 296);
  const geo = crate(0.66, 0.24, 0.03);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const normal = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) if (normal.getZ(i) < 0.9) uv.setXY(i, 0.01, 0.03);
  geo.clearGroups();
  return [geo, new THREE.MeshStandardMaterial({ map: canvasTexture(c), roughness: 0.7 })];
}
