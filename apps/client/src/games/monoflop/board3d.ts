import * as THREE from "three";
import { CAMP, CURRENCY, SIZE, TILES, type Deck, type MView } from "@tripot/shared";
import { Bills } from "../common/three/bills.js";
import { Deck3D, coinGeometry } from "../common/three/decks.js";
import { DiceCup } from "../common/three/dice-cup.js";
import { ease } from "../common/three/ease.js";
import { PawnTrack, type Stand } from "../common/three/pawn-track.js";
import { Stage3D } from "../common/three/stage3d.js";
import { drawIcon, type IconName } from "./scene/icons.js";
import { makeIsland, outline, type Island } from "./scene/island.js";
import { DECK_SPOTS, DICE_ZONE, SPOTS, WATER } from "./scene/layout.js";
import { pawnGeometry } from "./scene/pawns.js";
import { BANK, makeTerrace, type Terrace } from "./scene/terrace.js";
import { inPebble } from "./scene/pebbles.js";
import { heightAt } from "./scene/relief.js";
import { TileSet, type Owner } from "./scene/tiles.js";

/*
 * Plateau de MonoFlop : le Tour du Caillou. Les objets sont tous créés à l'ouverture (dalles,
 * anneaux, bâtiments, billets, pièces) puis montrés, cachés ou déplacés : une partie de trois heures
 * n'alloue rien de plus sur la carte graphique qu'une partie de trois minutes.
 */

/** Dessus de la table, sous le plateau. */
const TABLE = -0.37;
const PLAZA = TILES.findIndex((t) => t.kind === "plaza");
const COINS = 24;

const motif = (icon: IconName, ink: string, back: string) => (g: CanvasRenderingContext2D) => drawIcon(g, icon, 0, 0, 1, ink, back);

export class Board3D extends Stage3D {
  private readonly tiles: TileSet;
  private readonly island: Island;
  private readonly terrace: Terrace;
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
      corners: outline(),
      radius: WATER.a + 3,
    });
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.island = makeIsland(aniso);
    this.terrace = makeTerrace(TABLE);
    this.scene.add(this.island.group, this.terrace.group);

    this.tiles = new TileSet(aniso);
    this.scene.add(this.tiles.group);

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

    // Cagnotte : les pièces s'entassent devant le kiosque de la Place des Cocotiers.
    this.coins = new THREE.InstancedMesh(coinGeometry(), new THREE.MeshStandardMaterial({ color: 0xf0b84e, metalness: 0.45, roughness: 0.32 }), COINS);
    const spot = SPOTS[PLAZA]!;
    const inward = new THREE.Vector2(-spot.x, -spot.y).normalize().multiplyScalar(1.6);
    const ground = Math.max(0, heightAt(spot.x + inward.x, spot.y + inward.y)) + 0.015;
    const o = new THREE.Object3D();
    for (let k = 0; k < COINS; k++) {
      const stack = k % 4;
      o.position.set(spot.x + inward.x + [0, 0.27, 0.12, -0.22][stack]!, ground + Math.floor(k / 4) * 0.037, spot.y + inward.y + [0, 0.05, -0.24, -0.12][stack]!);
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

  // --- État ---------------------------------------------------------------------------------

  sync(view: MView): void {
    this.view = view;
    view.tiles.forEach((o, i) => {
      this.setOwner(i, o.owner, o.pledged);
      this.tiles.setLevel(i, o.level);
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

  /** Le propriétaire se lit à sa couleur et à son signe, le même qu'à côté de son nom. */
  setOwner(i: number, pid: string | null, pledged: boolean): void {
    const sign = this.view?.players.findIndex((p) => p.id === pid) ?? -1;
    const owner: Owner | null = pid && sign >= 0 ? { color: this.colorOf(pid), sign } : null;
    if (this.tiles.setOwner(i, owner, pledged)) void this.tween(700, (k) => (this.tiles.sink(i, k), this.pawns.restack()));
  }

  select(i: number | null): void {
    this.selected = i ?? -1;
    this.wake();
  }

  portrait(pid: string): HTMLCanvasElement | null {
    const p = this.pawns.get(pid);
    return p ? this.portraitOf(p.mesh) : null;
  }

  /** Place d'un pion sur sa dalle : au fond à droite, pour laisser le nom lisible. */
  private standOf(pos: number, k: number, n: number): Stand {
    const { x, y } = SPOTS[pos]!;
    const right = n === 1 ? 0.38 : 0.44 - (k % 3) * (0.62 / Math.max(1, Math.min(3, n) - 1));
    return { at: new THREE.Vector3(x + right, this.tiles.topOf(pos), y - 0.27 + Math.floor(k / 3) * 0.24), scale: n > 3 ? 0.68 : n > 1 ? 0.84 : 1 };
  }

  // --- Animations --------------------------------------------------------------------------------

  /** Le pion avance case par case, suivi par la caméra ; steps = 0 : trajet direct dans les airs. */
  async moveToken(pid: string, from: number, to: number, steps: number): Promise<void> {
    const follow = (at: THREE.Vector3) => this.shoot({ target: new THREE.Vector3(at.x * 0.95, 0.1, at.z * 0.88), dist: 8.6, pitch: 0.76, yaw: at.x * 0.02, aperture: 0.7 }, 3.2);
    if (steps === 0) await this.pawns.fly(pid, to, this.play, { ms: 1700, height: 1.7, follow });
    else {
      const path = Array.from({ length: Math.abs(steps) }, (_, k) => (((from + Math.sign(steps) * (k + 1)) % SIZE) + SIZE) % SIZE);
      // Longs trajets : mêmes bonds, un peu plus vifs, pour ne pas lasser.
      await this.pawns.walk(pid, path, this.play, { hop: path.length > 14 ? 210 : 350, follow, landed: (i) => this.dip(i) });
    }
    if (this.tiles.hasPlace(to)) {
      void this.tween(1500, (k) => this.tiles.pose(to, k));
      await this.wait(700);
    } else await this.wait(260);
    this.rig.rest();
  }

  /** La dalle s'enfonce un instant sous le poids du pion. */
  private dip(i: number): void {
    void this.tween(420, (k) => this.tiles.bump(i, -Math.sin(k * Math.PI) * (1 - k) * 0.07));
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

  /** Onde de couleur autour d'une dalle (achat, adjudication). */
  async pulseTile(i: number, color = 0xd96542): Promise<void> {
    const { x, y } = SPOTS[i]!;
    this.pulse.position.set(x, 0.14, y);
    this.pulse.material.color.set(color);
    this.pulse.visible = true;
    await this.tween(1100, (k) => {
      const e = ease.out(k);
      this.pulse.scale.set(1 + e * 0.9, 0.85 + e * 0.9, 1);
      this.pulse.material.opacity = 0.9 * (1 - e);
      this.tiles.bump(i, Math.sin(e * Math.PI) * 0.16, 0.6 + 0.4 * ease.outBack(Math.min(1, k * 1.6)));
    });
    this.pulse.visible = false;
  }

  /** Le bâtiment change de niveau : l'ancien s'aplatit, le nouveau pousse. */
  async buildAnim(i: number, level: number): Promise<void> {
    const { x, z } = this.tiles.lots[i]!;
    this.shoot({ target: new THREE.Vector3(x, 0.15, z), dist: 8, pitch: 0.72, aperture: 0.8 }, 1.8);
    if (this.tiles.levelOf(i) > 0) await this.tween(320, (k) => this.tiles.shape(i, 1 + k * 0.12, 1 - ease.inOut(k) * 0.98, 0));
    this.tiles.setLevel(i, level);
    if (level > 0) {
      await this.tween(950, (k) => {
        const e = ease.outBack(k);
        this.tiles.shape(i, 0.7 + 0.3 * e, e, (1 - ease.out(k)) * 0.9);
      });
    }
    this.tiles.shape(i, 1, 1, 0);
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

  /** Laptop à puce intégrée : seuls les pions, les dés, les cartes et les bâtiments portent encore une ombre. */
  protected override detail(low: boolean): void {
    this.island.detail(low);
    this.terrace.detail(low);
    this.tiles.detail(low);
  }

  // --- Stage3D -----------------------------------------------------------------------------------

  protected pick(ray: THREE.Ray): number {
    const hit = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.tiles.topOf(0)), new THREE.Vector3());
    return hit ? SPOTS.findIndex((s) => inPebble(hit.x - s.x, hit.z - s.y)) : -1;
  }

  protected highlight(zone: number): void {
    this.lit = zone;
  }

  protected tick(dt: number, now: number): void {
    this.island.live(now);
    this.terrace.live(now);
    const f = 1 - Math.exp(-dt * 11);
    for (let i = 0; i < SPOTS.length; i++) this.tiles.warm(i, i === this.selected ? 0.3 : i === this.lit ? 0.16 : 0, f);
    this.pawns.update(now);
    this.dice.update(dt);
  }

  protected get animating(): boolean {
    return this.dice.shaking;
  }
}
