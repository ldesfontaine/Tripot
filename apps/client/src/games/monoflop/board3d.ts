import * as THREE from "three";
import { CAMP, CURRENCY, SIZE, TILES, type Deck, type MView } from "@tripot/shared";
import { Bills } from "../common/three/bills.js";
import { Deck3D, coinGeometry } from "../common/three/decks.js";
import { DiceCup } from "../common/three/dice-cup.js";
import { ease } from "../common/three/ease.js";
import { PawnTrack, type Stand } from "../common/three/pawn-track.js";
import { Stage3D } from "../common/three/stage3d.js";
import { buildingGeometries, pontoonGeometry } from "./scene/buildings.js";
import { drawIcon, type IconName } from "./scene/icons.js";
import { WATER, makeIsland, type Island } from "./scene/island.js";
import { DECK_SPOTS, DICE_ZONE, PEBBLE, SPOTS, pontoonOffset } from "./scene/layout.js";
import { pawnGeometry } from "./scene/pawns.js";
import { BANK, makeTerrace, type Terrace } from "./scene/terrace.js";
import { collarGeometry, inPebble, pebbleAtlas, pebbleGeometry } from "./scene/pebbles.js";

/*
 * Plateau de MonoFlop : le Tour du Caillou. Les objets sont tous créés à l'ouverture (galets,
 * bouées, bâtiments, billets, pièces) puis montrés, cachés ou déplacés : une partie de trois heures
 * n'alloue rien de plus sur la carte graphique qu'une partie de trois minutes.
 */

const TOP = PEBBLE.top;
const AFLOAT = 0.03;
/** Dessus de la table, sous le plateau. */
const TABLE = -0.37;
/** Un bien en gage s'enfonce à fleur d'eau. */
const SUNK = -0.1;
const PLAZA = TILES.findIndex((t) => t.kind === "plaza");
const COINS = 24;
const BUILT = 1.08;

const motif = (icon: IconName, ink: string, back: string) => (g: CanvasRenderingContext2D) => drawIcon(g, icon, 0, 0, 1, ink, back);

interface TileProps {
  root: THREE.Group;
  pebble: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  collar: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  building: THREE.Mesh | null;
  pontoon: THREE.Mesh | null;
  level: number;
  owner: number | null;
  pledged: boolean;
}

export class Board3D extends Stage3D {
  private readonly tiles: TileProps[];
  private readonly island: Island;
  private readonly terrace: Terrace;
  private readonly levels = buildingGeometries();
  private readonly pawns: PawnTrack;
  private readonly pulse: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly dice: DiceCup;
  private readonly bills: Bills;
  private readonly decks: Record<Deck, Deck3D>;
  private readonly coins: THREE.InstancedMesh;
  private view: MView | null = null;
  private lit = -1;
  private selected = -1;

  constructor(host: HTMLElement) {
    super(host, {
      shot: { target: new THREE.Vector3(0, 0, 0.12), pitch: 1.09, yaw: 0, aperture: 0.1 },
      corners: [-1, 1].flatMap((x) => [new THREE.Vector3(x * (WATER.a + 0.3), 0.2, WATER.b + 0.2), new THREE.Vector3(x * (WATER.a + 0.1), 0.2, -WATER.b + 0.2), new THREE.Vector3(x * 2, 0.2, WATER.b + 0.45), new THREE.Vector3(x * 2, 0.2, -WATER.b - 0.4)]),
      radius: WATER.a + 3,
    });
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.island = makeIsland();
    this.terrace = makeTerrace(TABLE);
    this.scene.add(this.island.group, this.terrace.group);

    const atlas = pebbleAtlas(aniso);
    const planks = pontoonGeometry();
    this.tiles = SPOTS.map((s, i) => {
      const root = new THREE.Group();
      root.position.set(s.x, AFLOAT, s.y);
      const pebble = new THREE.Mesh(pebbleGeometry(i), new THREE.MeshPhysicalMaterial({ map: atlas, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.22, emissive: 0xfff0d8, emissiveIntensity: 0 }));
      pebble.castShadow = pebble.receiveShadow = true;
      const collar = new THREE.Mesh(collarGeometry(i), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15, emissiveIntensity: 0.22 }));
      collar.position.y = 0.045;
      collar.visible = false;
      collar.castShadow = true;
      root.add(pebble, collar);
      let building: THREE.Mesh | null = null;
      let pontoon: THREE.Mesh | null = null;
      if (TILES[i]!.kind === "land") {
        building = new THREE.Mesh(this.levels[1], this.buildingMat);
        pontoon = new THREE.Mesh(planks, this.buildingMat);
        const at = pontoonOffset(i);
        pontoon.position.set(s.x + at.x, 0, s.y + at.z);
        building.position.set(pontoon.position.x, 0.088, pontoon.position.z);
        building.scale.setScalar(BUILT);
        building.visible = pontoon.visible = false;
        building.castShadow = building.receiveShadow = pontoon.castShadow = pontoon.receiveShadow = true;
        this.scene.add(building, pontoon);
      }
      this.scene.add(root);
      return { root, pebble, collar, building, pontoon, level: 0, owner: null, pledged: false };
    });

    this.pulse = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.72, 56), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    this.pulse.rotation.x = -Math.PI / 2;
    this.pulse.visible = false;
    this.scene.add(this.pulse);

    this.pawns = new PawnTrack(this.scene, pawnGeometry, (pos, k, n) => this.standOf(pos, k, n));
    this.dice = new DiceCup(this.scene, 2, { ...DICE_ZONE, top: 0 });
    this.bills = new Bills(this.fx, CURRENCY);
    this.decks = {
      event: new Deck3D({ title: "Événement\nde la vie", back: "#edb84f", ink: "#5c2a1c", motif: motif("wave", "#5c2a1c", "#edb84f") }, DECK_SPOTS.event.clone().setY(0.05), 0.16, aniso),
      custom: new Deck3D({ title: "Coutume", back: "#69407b", ink: "#f7e4f5", motif: motif("knot", "#f7e4f5", "#69407b") }, DECK_SPOTS.custom.clone().setY(0.05), -0.16, aniso),
    };
    this.scene.add(this.decks.event.group, this.decks.custom.group);

    // Cagnotte : les pièces s'entassent sur l'eau, du côté intérieur de la Place des Cocotiers.
    this.coins = new THREE.InstancedMesh(coinGeometry(), new THREE.MeshStandardMaterial({ color: 0xf0b84e, metalness: 0.45, roughness: 0.32 }), COINS);
    const spot = SPOTS[PLAZA]!;
    const inward = new THREE.Vector2(-spot.x, -spot.y).normalize().multiplyScalar(0.98);
    const o = new THREE.Object3D();
    for (let k = 0; k < COINS; k++) {
      const stack = k % 4;
      o.position.set(spot.x + inward.x + [0, 0.27, 0.12, -0.22][stack]!, 0.01 + Math.floor(k / 4) * 0.037, spot.y + inward.y + [0, 0.05, -0.24, -0.12][stack]!);
      o.rotation.y = k * 1.3;
      o.updateMatrix();
      this.coins.setMatrixAt(k, o.matrix);
    }
    this.coins.count = 0;
    this.coins.frustumCulled = false;
    this.coins.castShadow = this.coins.receiveShadow = true;
    this.scene.add(this.coins);
    this.begin();
  }

  private readonly buildingMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });

  // --- État ---------------------------------------------------------------------------------

  sync(view: MView): void {
    this.view = view;
    view.tiles.forEach((o, i) => {
      this.setOwner(i, o.owner ? this.colorOf(o.owner) : null, o.pledged);
      this.setLevel(i, o.level);
    });
    this.pawns.sync(view.players, (p) => view.players.find((x) => x.id === p.id)!.bankrupt);
    this.setPot(view.pot);
    this.setTurn(view.ended ? null : (view.players[view.turn]?.id ?? null));
    this.wake();
  }

  private colorOf(pid: string): number {
    return this.view?.players.find((p) => p.id === pid)?.color ?? 0xffffff;
  }

  setPot(pot: number): void {
    this.coins.count = pot > 0 ? Math.min(COINS, 2 + Math.floor(pot / 260)) : 0;
  }

  setTurn(pid: string | null): void {
    this.pawns.setTurn(pid, pid ? this.colorOf(pid) : undefined);
  }

  setOwner(i: number, color: number | null, pledged: boolean): void {
    const t = this.tiles[i]!;
    if (t.owner !== color) {
      t.owner = color;
      t.collar.visible = color !== null;
      if (color !== null) {
        t.collar.material.color.set(color);
        t.collar.material.emissive.set(color);
      }
    }
    if (t.pledged !== pledged) {
      t.pledged = pledged;
      t.pebble.material.color.set(pledged ? 0x8d7f96 : 0xffffff);
      const from = t.root.position.y;
      void this.tween(700, (k) => (t.root.position.y = from + ((pledged ? SUNK : AFLOAT) - from) * ease.inOut(k)));
    }
  }

  private setLevel(i: number, level: number): void {
    const t = this.tiles[i]!;
    if (!t.building || t.level === level) return;
    t.level = level;
    t.building.visible = level > 0;
    if (t.pontoon) t.pontoon.visible = level > 0;
    if (level > 0) t.building.geometry = this.levels[level]!;
  }

  select(i: number | null): void {
    this.selected = i ?? -1;
    this.wake();
  }

  portrait(pid: string): HTMLCanvasElement | null {
    const p = this.pawns.get(pid);
    return p ? this.portraitOf(p.mesh) : null;
  }

  /** Place d'un pion sur son galet : au fond à droite, pour laisser le nom lisible. */
  private standOf(pos: number, k: number, n: number): Stand {
    const { x, y } = SPOTS[pos]!;
    const right = n === 1 ? 0.3 : 0.44 - (k % 3) * (0.62 / Math.max(1, Math.min(3, n) - 1));
    return { at: new THREE.Vector3(x + right, this.tiles[pos]!.root.position.y + TOP, y - 0.27 + Math.floor(k / 3) * 0.24), scale: n > 3 ? 0.68 : n > 1 ? 0.84 : 1 };
  }

  // --- Animations --------------------------------------------------------------------------------

  /** Le pion avance galet par galet, suivi par la caméra ; steps = 0 : trajet direct dans les airs. */
  async moveToken(pid: string, from: number, to: number, steps: number): Promise<void> {
    const follow = (at: THREE.Vector3) => this.shoot({ target: new THREE.Vector3(at.x * 0.86, 0.1, at.z * 0.82), dist: 11.5, pitch: 0.8, yaw: at.x * 0.02, aperture: 0.75 }, 1.7);
    if (steps === 0) await this.pawns.fly(pid, to, this.play, { ms: 1700, height: 1.7, follow });
    else {
      const path = Array.from({ length: Math.abs(steps) }, (_, k) => (((from + Math.sign(steps) * (k + 1)) % SIZE) + SIZE) % SIZE);
      // Longs trajets : mêmes bonds, un peu plus vifs, pour ne pas lasser.
      await this.pawns.walk(pid, path, this.play, { hop: path.length > 14 ? 210 : 350, follow, landed: (i) => this.dip(i) });
    }
    await this.wait(260);
    this.rig.rest();
  }

  /** Le galet s'enfonce un instant sous le poids du pion. */
  private dip(i: number): void {
    const t = this.tiles[i]!;
    const rest = t.pledged ? SUNK : AFLOAT;
    void this.tween(420, (k) => (t.root.position.y = rest - Math.sin(k * Math.PI) * (1 - k) * 0.07));
  }

  startShake(): void {
    this.dice.shake();
    this.shoot({ target: new THREE.Vector3(DICE_ZONE.x, 0.4, DICE_ZONE.z), dist: 9.5, pitch: 0.72, aperture: 0.8 }, 2.2);
    this.wake();
  }

  /** Lancer d'un ou deux dés, vers les valeurs tirées par le serveur. */
  async showDice(values: number[]): Promise<void> {
    this.shoot({ target: new THREE.Vector3(DICE_ZONE.x, 0.2, DICE_ZONE.z), dist: 8.2, pitch: 0.86, aperture: 0.8 }, 2);
    await this.dice.throwTo(values, this.play);
    await this.wait(520);
    this.rig.rest();
  }

  /** Billets qui vont d'un joueur (ou de la banque, null) à un autre, ou vers la cagnotte. */
  async pay(from: string | null, to: string | null, amount: number, pot: boolean): Promise<void> {
    const bank = BANK.clone().setY(0.1);
    const potAt = new THREE.Vector3(SPOTS[PLAZA]!.x, 0.35, SPOTS[PLAZA]!.y);
    const at = (id: string | null) => (id ? this.pawns.get(id)?.mesh.position.clone().setY(0.55) : undefined) ?? (pot ? potAt : bank);
    const n = Math.min(8, 1 + Math.floor(amount / 450));
    await this.tween(1050 + n * 60, this.bills.flight(at(from), at(to), n, 1.25));
  }

  async drawCard(deck: Deck): Promise<void> {
    const d = this.decks[deck];
    this.shoot({ target: d.group.position.clone().setY(0.5), dist: 9.5, pitch: 0.85, aperture: 0.7 }, 2.2);
    await this.tween(950, (k) => d.lift(k));
    this.rig.rest();
  }

  /** Onde de couleur autour d'un galet (achat, adjudication). */
  async pulseTile(i: number, color = 0xd96542): Promise<void> {
    const { x, y } = SPOTS[i]!;
    const t = this.tiles[i]!;
    this.pulse.position.set(x, 0.06, y);
    this.pulse.material.color.set(color);
    this.pulse.visible = true;
    const rest = t.pledged ? SUNK : AFLOAT;
    await this.tween(1100, (k) => {
      const e = ease.out(k);
      this.pulse.scale.set(1 + e * 0.9, 0.85 + e * 0.9, 1);
      this.pulse.material.opacity = 0.9 * (1 - e);
      t.root.position.y = rest + Math.sin(ease.out(k) * Math.PI) * 0.16;
      const s = 0.6 + 0.4 * ease.outBack(Math.min(1, k * 1.6));
      if (t.collar.visible) t.collar.scale.set(s, 1, s);
    });
    this.pulse.visible = false;
  }

  /** Le bâtiment change de niveau : l'ancien s'aplatit, le nouveau pousse. */
  async buildAnim(i: number, level: number): Promise<void> {
    const t = this.tiles[i]!;
    const b = t.building;
    if (!b) return;
    const { x, z } = b.position;
    this.shoot({ target: new THREE.Vector3(x, 0.15, z), dist: 9, pitch: 0.72, aperture: 0.8 }, 1.8);
    if (t.level > 0) await this.tween(320, (k) => b.scale.set(BUILT * (1 + k * 0.12), BUILT * (1 - ease.inOut(k) * 0.98), BUILT * (1 + k * 0.12)));
    this.setLevel(i, level);
    if (level > 0) {
      await this.tween(950, (k) => {
        const e = ease.outBack(k);
        b.scale.set(BUILT * (0.7 + 0.3 * e), BUILT * Math.max(0.02, e), BUILT * (0.7 + 0.3 * e));
        b.rotation.y = (1 - ease.out(k)) * 0.9;
      });
    }
    b.scale.setScalar(BUILT);
    b.rotation.y = 0;
    await this.wait(380);
    this.rig.rest();
  }

  /** Le fourgon : la caméra se pose sur le Camp Est. */
  async showCamp(): Promise<void> {
    const { x, y } = SPOTS[CAMP]!;
    this.shoot({ target: new THREE.Vector3(x * 0.9, 0.1, y * 0.85), dist: 9.5, pitch: 0.75, aperture: 0.8 }, 2);
    await this.wait(700);
    this.rig.rest();
  }

  // --- Stage3D -----------------------------------------------------------------------------------

  protected pick(ray: THREE.Ray): number {
    const hit = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -(AFLOAT + TOP)), new THREE.Vector3());
    return hit ? SPOTS.findIndex((s) => inPebble(hit.x - s.x, hit.z - s.y)) : -1;
  }

  protected highlight(zone: number): void {
    this.lit = zone;
  }

  protected tick(dt: number, now: number): void {
    this.island.live(now);
    this.terrace.live(now);
    const f = 1 - Math.exp(-dt * 11);
    this.tiles.forEach((t, i) => {
      const goal = i === this.selected ? 0.34 : i === this.lit ? 0.2 : 0;
      const m = t.pebble.material;
      m.emissiveIntensity += (goal * 0.55 - m.emissiveIntensity) * f;
      t.pebble.position.y += (goal * 0.22 - t.pebble.position.y) * f;
    });
    this.pawns.update(now);
    this.dice.update(dt);
  }

  protected get animating(): boolean {
    return this.dice.shaking;
  }

  override destroy(): void {
    super.destroy();
    // Niveaux de bâtiment jamais montrés : hors de la scène, donc à libérer ici.
    for (const g of this.levels) g.dispose();
  }
}
