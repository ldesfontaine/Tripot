import * as THREE from "three";
import { REGIONS, TILES } from "@tripot/shared";
import { ease } from "../../common/three/ease.js";
import { assemble, paint, rod } from "../../common/three/shapes.js";
import { canvasTexture, makeCanvas } from "../../common/three/textures.js";
import { buildingGeometries, gardenGeometry, pontoonGeometry } from "./buildings.js";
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
const LAGOON = REGIONS.findIndex((r) => r.name === "Le Lagon");
/** Sol des parcelles : le même ton que le quartier. */
const GARDEN = [0xb5a062, 0xa9613c, 0xf0dcb0, 0x8f4230, 0xcbbba2, 0xb98552, 0xf0d6a2];

export interface Owner {
  color: number;
  /** Rang du joueur à la table : donne son signe. */
  sign: number;
}

interface TileState {
  owner: Owner | null;
  pledged: boolean;
  level: number;
  /** Hauteur ajoutée par une animation, et par le survol. */
  bump: number;
  lift: number;
  glow: number;
  ring: number;
}

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

export class TileSet {
  readonly group = new THREE.Group();
  readonly lots = SPOTS.map((s, i) => ({ x: s.x + lotOffset(i).x, z: s.y + lotOffset(i).z }));
  private readonly states: TileState[] = SPOTS.map(() => ({ owner: null, pledged: false, level: 0, bump: 0, lift: 0, glow: 0, ring: 1 }));
  private readonly rest = new Float32Array(SPOTS.length).fill(SET);
  private readonly pebbles: THREE.BatchedMesh;
  private readonly collars: THREE.BatchedMesh;
  private readonly works: THREE.BatchedMesh;
  private readonly levels: number[];
  private readonly built = new Map<number, number>();
  private readonly places = new Map<number, { place: Place; part: number }>();
  private readonly medals: THREE.InstancedMesh;
  private readonly signs: THREE.InstancedMesh[];
  private readonly pips: THREE.InstancedMesh;
  private readonly flags: THREE.InstancedMesh;
  private readonly boards: THREE.InstancedMesh;
  private readonly o = new THREE.Object3D();
  private readonly c = new THREE.Color();

  constructor(anisotropy: number) {
    const n = SPOTS.length;
    const batch = (geos: THREE.BufferGeometry[], instances: number, material: THREE.Material): [THREE.BatchedMesh, number[]] => {
      const size = (f: (g: THREE.BufferGeometry) => number) => geos.reduce((a, g) => a + f(g), 0);
      const m = new THREE.BatchedMesh(instances, size((g) => g.attributes.position!.count), size((g) => g.index?.count ?? 0) || undefined, material);
      const ids = geos.map((g) => m.addGeometry(g));
      for (const g of geos) g.dispose();
      m.sortObjects = false;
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
    const painted = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
    const levels = buildingGeometries();
    const spots = SPOTS.map((_, i) => makePlace(i));
    const geos = [...levels, ...spots.flatMap((p) => (p ? [p.body, p.part] : []))];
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

    // Parcelles : jardin à terre, ponton sur le lagon.
    const lands = TILES.filter((t) => t.kind === "land").map((t) => t.i);
    for (const [geo, list] of [[gardenGeometry(), lands.filter((i) => TILES[i]!.region !== LAGOON)], [pontoonGeometry(), lands.filter((i) => TILES[i]!.region === LAGOON)]] as const) {
      const m = this.instances(geo, list.length, painted);
      list.forEach((i, k) => {
        const { x, z } = this.lots[i]!;
        m.setMatrixAt(k, new THREE.Matrix4().makeTranslation(x, 0, z));
        m.setColorAt(k, this.c.set(TILES[i]!.region === LAGOON ? 0xffffff : GARDEN[TILES[i]!.region!]!));
      });
    }

    const enamel = new THREE.MeshStandardMaterial({ roughness: 0.45 });
    this.medals = this.instances(rod(0.165, 0.035, 20), n, enamel);
    const ink = new THREE.MeshStandardMaterial({ color: 0x2a1b2c, roughness: 0.7 });
    this.signs = EMBLEMS.map(({ points }) => {
      const g = new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x * 0.105, -y * 0.105))));
      return this.instances(g.rotateX(-Math.PI / 2).translate(0, 0.0185, 0), n, ink);
    });
    this.pips = this.instances(rod(0.05, 0.05, 9, 0.034), n * 4, new THREE.MeshStandardMaterial({ color: 0xfffaf0, roughness: 0.4 }));
    this.flags = this.instances(assemble([paint(rod(0.011, 0.5, 6), 0x4a2f27, [0, 0.25, 0]), paint(crate(0.22, 0.14, 0.012), 0xffffff, [0.115, 0.42, 0])]), n, painted);
    this.boards = this.instances(crate(0.66, 0.24, 0.03), n, boardMaterials());
    for (const m of [this.medals, ...this.signs, this.pips, this.flags, this.boards]) for (let k = 0; k < m.count; k++) m.setMatrixAt(k, HIDDEN);
    for (let i = 0; i < n; i++) this.refresh(i);
  }

  /** Cran bas : seuls les bâtiments et les petits lieux portent encore une ombre. */
  detail(low: boolean): void {
    for (const m of this.group.children as THREE.Mesh[]) m.castShadow = !low || m === this.works;
  }

  private instances(geo: THREE.BufferGeometry, count: number, material: THREE.Material | THREE.Material[]): THREE.InstancedMesh {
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

  ownerOf(i: number): Owner | null {
    return this.states[i]!.owner;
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
    this.pebbles.setColorAt(i, this.c.set(t.pledged ? 0x9a8c9c : 0xffffff).multiplyScalar(1 + t.glow));
    this.collars.setVisibleAt(i, !!t.owner);
    if (t.owner) {
      // Même enfoncée, une dalle en gage garde l'anneau de son propriétaire.
      at(s.x, Math.max(y + 0.075, GROUND + 0.02), s.y);
      o.scale.set(t.ring, 1, t.ring);
      o.updateMatrix();
      this.collars.setMatrixAt(i, o.matrix);
      this.collars.setColorAt(i, this.c.set(t.owner.color));
    }
    const medal = t.owner ? at(s.x - 0.42, y + PEBBLE.top + 0.045, s.y - 0.33, 1, 0.3) : HIDDEN;
    this.medals.setMatrixAt(i, medal);
    if (t.owner) this.medals.setColorAt(i, this.c.set(t.owner.color));
    this.signs.forEach((m, k) => m.setMatrixAt(i, t.owner && t.owner.sign % this.signs.length === k ? medal : HIDDEN));
    for (let k = 0; k < 4; k++) this.pips.setMatrixAt(i * 4 + k, k < t.level ? at(s.x - 0.17 + k * 0.115, y + PEBBLE.top + 0.012, s.y - 0.37) : HIDDEN);
    const lot = this.lots[i]!;
    this.flags.setMatrixAt(i, t.owner ? at(lot.x - 0.27, GROUND, lot.z - 0.2) : HIDDEN);
    if (t.owner) this.flags.setColorAt(i, this.c.set(t.owner.color));
    this.boards.setMatrixAt(i, t.pledged ? at(lot.x + 0.02, GROUND + 0.17, lot.z + 0.16, 1, -0.5) : HIDDEN);
    for (const m of [this.medals, ...this.signs, this.pips, this.flags, this.boards]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  /** Renvoie vrai si le gage a changé : la dalle doit alors descendre ou remonter. */
  setOwner(i: number, owner: Owner | null, pledged: boolean): boolean {
    const t = this.states[i]!;
    const moved = t.pledged !== pledged;
    if (!moved && t.owner?.color === owner?.color && t.owner?.sign === owner?.sign) return false;
    t.owner = owner;
    t.pledged = pledged;
    this.refresh(i);
    return moved;
  }

  /** Descente (ou remontée) d'un bien mis en gage, k de 0 à 1. */
  sink(i: number, k: number): void {
    const [from, to] = this.states[i]!.pledged ? [SET, SUNK] : [SUNK, SET];
    this.rest[i] = from + (to - from) * ease.inOut(k);
    this.refresh(i);
  }

  setLevel(i: number, level: number): void {
    const t = this.states[i]!;
    const id = this.built.get(i);
    if (id === undefined || t.level === level) return;
    t.level = level;
    this.works.setVisibleAt(id, level > 0);
    if (level > 0) this.works.setGeometryIdAt(id, this.levels[level]!);
    this.shape(i, 1, 1, 0);
    this.refresh(i);
  }

  /** Déforme le bâtiment pendant un chantier. */
  shape(i: number, wide: number, tall: number, turn: number): void {
    const id = this.built.get(i);
    if (id !== undefined) this.works.setMatrixAt(id, this.lotMatrix(i, BUILT * wide, BUILT * Math.max(0.02, tall), turn));
  }

  /** Soubresaut d'une dalle, et ouverture de l'anneau du propriétaire. */
  bump(i: number, dy: number, ring = 1): void {
    Object.assign(this.states[i]!, { bump: dy, ring });
    this.refresh(i);
  }

  /** Lueur du survol et de la sélection : glisse vers son but. */
  warm(i: number, goal: number, f: number): void {
    const t = this.states[i]!;
    if (Math.abs(goal - t.glow) < 0.002) return;
    t.glow += (goal - t.glow) * f;
    t.lift = t.glow * 0.3;
    this.refresh(i);
  }

  hasPlace(i: number): boolean {
    return this.places.has(i);
  }

  /** Scène d'un petit lieu, k de 0 à 1. */
  pose(i: number, k: number): void {
    const p = this.places.get(i);
    if (!p) return;
    const part = new THREE.Object3D();
    p.place.pose(part, k >= 1 ? 0 : k);
    part.updateMatrix();
    this.works.setMatrixAt(p.part, part.matrix.premultiply(this.lotMatrix(i)));
  }
}

/** Panneau « En gage » : planche claire, lettres rouges, planté sur la parcelle. */
function boardMaterials(): THREE.Material[] {
  const [c, g] = makeCanvas(330, 120);
  g.fillStyle = "#fbf1de";
  g.fillRect(0, 0, 330, 120);
  g.strokeStyle = "#9b2f3e";
  g.lineWidth = 9;
  g.strokeRect(8, 8, 314, 104);
  g.fillStyle = "#9b2f3e";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "800 70px 'Bricolage Grotesque Variable', sans-serif";
  g.fillText("En gage", 165, 64, 296);
  const edge = new THREE.MeshStandardMaterial({ color: 0x9b2f3e, roughness: 0.7 });
  const face = new THREE.MeshStandardMaterial({ map: canvasTexture(c), roughness: 0.7 });
  return [edge, edge, edge, edge, face, edge];
}
