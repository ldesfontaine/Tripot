import * as THREE from "three";
import { CAMP, CURRENCY, SIZE, TILES, type Deck, type MView } from "@tripot/shared";
import type { Living } from "../common/three/backdrop.js";
import { Bills } from "../common/three/bills.js";
import { Deck3D, coinGeometry } from "../common/three/decks.js";
import { gentle } from "../common/prefs.js";
import { DiceCup } from "../common/three/dice-cup.js";
import { ease, span } from "../common/three/ease.js";
import { Confetti, Dust } from "../common/three/motes.js";
import { pieceMaterial, tinted, type Pieces } from "../common/three/pieces.js";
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
/** La caméra s'approche d'abord ; l'action commence quand on la voit bien. */
const APPROACH = 480;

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
  private readonly piles: { x: number; y: number; z: number; r: number }[] = [];
  private readonly dust: Dust;
  private readonly confetti: Confetti;
  private readonly o = new THREE.Object3D();
  private readonly at = new THREE.Vector3();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private view: MView | null = null;
  private lit = -1;
  private selected = -1;
  /** Joueur dont les terrains ressortent. */
  private shown: string | null = null;
  /** Terrain aux enchères : il reste soulevé tant qu'on enchérit. */
  private onSale = -1;
  /** Animations en cours sur les bâtiments et les petits lieux. */
  private works = 0;

  constructor(host: HTMLElement, pieces: Pieces | null = null, private readonly me: string | null = null) {
    super(host, {
      shot: { target: new THREE.Vector3(0, 0, 0.12), pitch: 1.09, yaw: 0, aperture: 0.1 },
      corners: outline(),
      radius: WATER.a + 3,
      alive: true,
      // Fin d'après-midi au bord du lagon : soleil bas et doré, ombres un peu bleues.
      mood: { key: 0xffd9a0, power: 3.1, rim: 0xa9b8ec, rimPower: 0.8, ambient: 0.98, room: 0x2b2530, back: 0x1a1210 },
    });
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.island = makeIsland(aniso);
    this.terrace = makeTerrace(TABLE);
    this.scene.add(this.island.group, this.terrace.group);

    this.tiles = new TileSet(aniso, pieces?.buildings);
    this.scene.add(this.tiles.group);

    this.pulse = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.72, 56), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    this.pulse.rotation.x = -Math.PI / 2;
    this.pulse.visible = false;
    this.scene.add(this.pulse);

    this.pawns = new PawnTrack(
      this.scene,
      (kind, color, low) => {
        const m = pieces?.pawns[kind % pieces.pawns.length];
        return m ? tinted(low ? m.low : m.high, color) : pawnGeometry(kind, color);
      },
      (pos, k, n) => this.standOf(pos, k, n),
      pieces ? pieceMaterial(0.34, 0.9) : undefined,
    );
    this.dice = new DiceCup(this.scene, 2, { ...DICE_ZONE, top: 0 }, pieces?.die);
    this.bills = new Bills(this.fx, CURRENCY);
    this.dust = new Dust(this.fx);
    this.confetti = new Confetti(this.fx);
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
    for (let k = 0; k < COINS; k++) {
      const stack = k % 4;
      this.piles.push({ x: spot.x + inward.x + [0, 0.27, 0.12, -0.22][stack]!, y: ground + Math.floor(k / 4) * 0.037, z: spot.y + inward.y + [0, 0.05, -0.24, -0.12][stack]!, r: k * 1.3 });
      this.coin(k, 0);
    }
    this.coins.count = 0;
    this.coins.frustumCulled = false;
    this.coins.castShadow = this.coins.receiveShadow = true;
    this.scene.add(this.coins);
    this.begin();
  }

  protected get movers(): THREE.Object3D[] {
    return [this.pawns.mover, this.dice.mover, this.bills.mover, this.decks.event.flyer, this.decks.custom.flyer, this.coins];
  }

  // --- État ---------------------------------------------------------------------------------

  sync(view: MView): void {
    this.view = view;
    view.tiles.forEach((o, i) => {
      this.setOwner(i, o.owner, o.pledged);
      this.tiles.setLevel(i, o.level);
    });
    this.pawns.sync(view.players, (p) => view.players.find((x) => x.id === p.id)!.bankrupt);
    this.coins.count = this.coinsFor(view.pot);
    this.onSale = view.stage.k === "auction" ? view.stage.tile : -1;
    this.setTurn(view.ended ? null : (view.players[view.turn]?.id ?? null));
    this.wake();
  }

  private colorOf(pid: string): number {
    return this.view?.players.find((p) => p.id === pid)?.color ?? 0xffffff;
  }

  private coinsFor(pot: number): number {
    return pot > 0 ? Math.min(COINS, 2 + Math.floor(pot / 260)) : 0;
  }

  /** Pièce n° k de la cagnotte, levée de `up`. */
  private coin(k: number, up: number): void {
    const p = this.piles[k]!;
    this.o.position.set(p.x, p.y + up, p.z);
    this.o.rotation.set(up * 1.4, p.r, up * 0.9);
    this.o.updateMatrix();
    this.coins.setMatrixAt(k, this.o.matrix);
    this.coins.instanceMatrix.needsUpdate = true;
  }

  /** La cagnotte change : les pièces tombent une à une sur leur pile, ou s'en vont d'un coup. */
  setPot(pot: number): void {
    const from = this.coins.count;
    const to = this.coinsFor(pot);
    this.coins.count = to;
    this.wake();
    if (to <= from) return;
    void this.tween(500 + (to - from) * 45, (k) => {
      for (let c = from; c < to; c++) {
        const t = span(k, ((c - from) / (to - from)) * 0.55, ((c - from) / (to - from)) * 0.55 + 0.45);
        this.coin(c, (1 - ease.drop(t)) * 1.3 + (t ? 0 : 60));
      }
    });
  }

  setTurn(pid: string | null): void {
    this.pawns.setTurn(pid, pid ? this.colorOf(pid) : undefined);
    this.wake();
  }

  private ownerOf(pid: string | null): Owner | null {
    // Le propriétaire se lit à sa couleur et à son signe, le même qu'à côté de son nom.
    const sign = this.view?.players.findIndex((p) => p.id === pid) ?? -1;
    return pid && sign >= 0 ? { color: this.colorOf(pid), sign, mine: pid === this.me } : null;
  }

  private setOwner(i: number, pid: string | null, pledged: boolean): void {
    if (this.tiles.setOwner(i, this.ownerOf(pid), pledged)) void this.sink(i);
  }

  private sink(i: number): Promise<void> {
    return this.tween(1000, (k) => {
      this.tiles.sink(i, k);
      this.pawns.restack();
    });
  }

  /** Mise en gage, ou rachat : la dalle descend, le panneau se plante. */
  async pledge(i: number, pid: string, on: boolean): Promise<void> {
    if (!this.tiles.setOwner(i, this.ownerOf(pid), on)) return;
    this.lookAt(i, 7.4);
    await this.wait(APPROACH);
    await this.sink(i);
    await this.wait(260);
    this.rig.rest();
  }

  spotlight(pid: string | null): void {
    this.shown = pid;
    this.wake();
  }

  select(i: number | null): void {
    this.selected = i ?? -1;
    this.wake();
  }

  portrait(pid: string): HTMLCanvasElement | null {
    const p = this.pawns.get(pid);
    return p ? this.portraitOf(p.mesh) : null;
  }

  /** Place d'un pion sur sa dalle : au bord du fond, de droite à gauche, pour laisser lisibles le nom et le signe du propriétaire. */
  private standOf(pos: number, k: number, n: number): Stand {
    const { x, y } = SPOTS[pos]!;
    const back = k > 2;
    const right = n === 1 ? 0.44 : n === 2 ? 0.45 - k * 0.35 : 0.47 - (k % 3) * 0.29 - (back ? 0.14 : 0);
    return { at: new THREE.Vector3(x + right, this.tiles.topOf(pos), y - (n === 1 ? 0.35 : back ? 0.5 : 0.3)), scale: n === 1 ? 1.22 : n === 2 ? 1.02 : n === 3 ? 0.88 : 0.78 };
  }

  // --- Animations --------------------------------------------------------------------------------

  private readonly follow = (at: THREE.Vector3, first: boolean): void => {
    if (first) this.shoot({ target: this.at.set(at.x * 0.95, 0.1, at.z * 0.88), dist: 8.6, pitch: 0.76, yaw: at.x * 0.02, aperture: 0.7 }, 2.9);
    else this.rig.aim(at.x * 0.95, 0.1, at.z * 0.88);
  };

  /** Gros plan sur une case et sa parcelle. */
  private lookAt(i: number, dist: number, stiffness = 2.6): void {
    const { x, y } = SPOTS[i]!;
    const lot = this.tiles.lots[i]!;
    this.shoot({ target: this.at.set((x + lot.x) / 2, 0.12, (y + lot.z) / 2), dist, pitch: 0.8, yaw: x * 0.02, aperture: 0.7 }, stiffness);
  }

  /** Le pion avance case par case, suivi par la caméra ; steps = 0 : trajet direct dans les airs. */
  async moveToken(pid: string, from: number, to: number, steps: number): Promise<void> {
    const landed = (i: number, last: boolean) => {
      this.dip(i, last ? 1.5 : 1);
      if (last) this.dust.puff(this.at.set(SPOTS[i]!.x + 0.44, this.tiles.topOf(i), SPOTS[i]!.y - 0.35), 7, 0.6);
    };
    // La caméra le trouve d'abord : le premier bond ne se joue pas de loin.
    const pawn = this.pawns.get(pid);
    if (pawn) this.follow(pawn.mesh.position, true);
    await this.wait(300);
    if (steps === 0) await this.pawns.fly(pid, to, this.play, { ms: 1800, height: 1.55, follow: this.follow, landed });
    else {
      const path = Array.from({ length: Math.abs(steps) }, (_, k) => (((from + Math.sign(steps) * (k + 1)) % SIZE) + SIZE) % SIZE);
      // Longs trajets : mêmes bonds, un peu plus vifs, pour ne pas lasser.
      await this.pawns.walk(pid, path, this.play, { hop: path.length > 14 ? 220 : 350, follow: this.follow, landed });
    }
    if (this.tiles.hasPlace(to)) {
      void this.visit(to);
      await this.wait(760);
    } else await this.wait(320);
    this.rig.rest();
  }

  /** Le petit lieu d'une case joue sa scène. */
  private visit(i: number): Promise<void> {
    return this.working(() => this.tween(1700, (k) => this.tiles.pose(i, k)));
  }

  /** Le temps d'une animation, les bâtiments rejoignent les pièces dont l'ombre bouge. */
  private async working(run: () => Promise<void>): Promise<void> {
    if (!this.works++) this.mover(this.tiles.buildings, true);
    await run();
    if (!--this.works) this.mover(this.tiles.buildings, false);
  }

  /** La dalle s'enfonce un instant sous le poids du pion, puis remonte un rien trop haut. */
  private dip(i: number, force: number): void {
    void this.tween(520, (k) => this.tiles.bump(i, -Math.sin(k * Math.PI * 2) * (1 - k) ** 1.6 * 0.055 * force));
  }

  stopShake(): void {
    if (!this.dice.shaking) return;
    this.dice.drop();
    this.rig.rest();
    this.wake();
  }

  /** Petit coup reçu par un pion : il se tasse (négatif) ou se redresse. */
  nudge(pid: string, force: number): void {
    this.pawns.nudge(pid, force);
    this.wake();
  }

  startShake(): void {
    this.dice.shake();
    this.shoot({ target: this.at.set(DICE_ZONE.x + 0.35, 0.4, DICE_ZONE.z), dist: 9.5, pitch: 0.74, aperture: 0.8 }, 2.2);
    this.wake();
  }

  /** Lancer d'un ou deux dés, vers les valeurs tirées par le serveur. */
  async showDice(values: number[]): Promise<void> {
    this.shoot({ target: this.at.set(DICE_ZONE.x, 0.2, DICE_ZONE.z), dist: 8.2, pitch: 0.88, aperture: 0.8 }, 1.8);
    await this.dice.throwTo(values, this.play);
    await this.wait(380);
    this.rig.rest();
  }

  /** Billets qui vont d'un joueur (ou de la banque, null) à un autre, ou vers la cagnotte ; `paid` : l'argent est arrivé. */
  async pay(from: string | null, to: string | null, amount: number, pot: boolean, paid: () => void = () => {}): Promise<void> {
    const at = (id: string | null) => {
      const p = id ? this.pawns.get(id) : undefined;
      if (p) return p.mesh.position.clone().setY(p.ground + 0.42);
      return pot ? new THREE.Vector3(this.piles[0]!.x, this.piles[0]!.y + 0.12, this.piles[0]!.z) : BANK.clone().setY(0.1);
    };
    const n = Math.min(8, 1 + Math.floor(amount / 450));
    if (from) this.pawns.nudge(from, -2.2);
    let first = true;
    await this.tween(1250 + n * 70, this.bills.flight(at(from), at(to), n, 1.05, () => {
      if (to) this.pawns.nudge(to, first ? 2.4 : 1.2);
      if (first) paid();
      first = false;
    }));
  }

  /** La carte quitte le paquet et vient devant l'objectif ; la carte lisible prend sa place. */
  async drawCard(deck: Deck): Promise<void> {
    const d = this.decks[deck];
    if (gentle()) return;
    this.shoot({ target: this.at.copy(d.group.position).setY(0.5), dist: 10.5, pitch: 0.9, aperture: 0.7 }, 2);
    const near = this.cardDistance();
    let up = 0;
    this.held = () => d.lift(up, this.camera, near);
    await this.tween(1250, (k) => {
      up = k;
      this.focus = THREE.MathUtils.lerp(this.rig.focusDistance, near, ease.inOutSine(k));
    });
    // Elle reste derrière la carte lisible le temps que celle-ci apparaisse.
    void this.tween(200, (k) => {
      if (k < 1) return;
      this.held = null;
      d.put();
      this.focus = null;
    });
  }

  /** Onde de couleur autour d'une dalle. */
  async pulseTile(i: number, color = 0xd96542, strength = 1): Promise<void> {
    const { x, y } = SPOTS[i]!;
    this.pulse.position.set(x, this.tiles.topOf(i) + 0.03, y);
    this.pulse.material.color.set(color);
    this.pulse.visible = true;
    await this.tween(1000, (k) => {
      const e = ease.out(k);
      this.pulse.scale.set(1.05 + e * 0.75 * strength, 0.9 + e * 0.75 * strength, 1);
      this.pulse.material.opacity = 0.85 * (1 - e) * strength;
      this.tiles.bump(i, Math.sin(ease.out(span(k, 0, 0.6)) * Math.PI) * 0.1 * strength);
    });
    this.pulse.visible = false;
  }

  /** Mise aux enchères : la dalle se soulève et y reste. */
  async auction(i: number): Promise<void> {
    this.onSale = i;
    this.lookAt(i, 8.8);
    await this.wait(APPROACH);
    await this.pulseTile(i);
    this.rig.rest();
  }

  /** Une offre : une onde à la couleur de l'enchérisseur. */
  bid(color: number): Promise<void> {
    return this.onSale < 0 ? Promise.resolve() : this.pulseTile(this.onSale, color, 0.8);
  }

  /** Un terrain change de mains : l'anneau descend et se pose, la médaille tourne, le drapeau sort de terre. */
  async claim(i: number, pid: string): Promise<void> {
    this.onSale = -1;
    this.lookAt(i, 7.4);
    await this.wait(APPROACH);
    void this.pulseTile(i, this.colorOf(pid), 0.7);
    await this.take(i, pid);
    await this.wait(240);
    this.rig.rest();
  }

  /** Pose les marques d'un propriétaire, après avoir retiré celles du précédent. */
  private async take(i: number, pid: string | null, delay = 0): Promise<void> {
    if (delay) await this.wait(delay);
    if (this.tiles.ownerOf(i)) {
      // La dalle se soulève pour quitter son propriétaire : visible même du bout de la table.
      await this.tween(460, (k) => {
        this.tiles.bump(i, ease.out(k) * 0.3);
        this.tiles.claim(i, 1 - k);
      });
      void this.tween(700, (k) => this.tiles.bump(i, (1 - ease.drop(k)) * 0.3));
    }
    this.tiles.setOwner(i, this.ownerOf(pid), this.tiles.pledged(i) && !!pid);
    if (pid) await this.tween(1150, (k) => this.tiles.claim(i, k));
  }

  /** Échange conclu : les terrains changent de couleur presque ensemble. */
  async swap(a: string, b: string, given: number[], got: number[]): Promise<void> {
    this.pawns.nudge(a, 3);
    this.pawns.nudge(b, 3);
    const moves = [...given.map((i) => [i, b] as const), ...got.map((i) => [i, a] as const)];
    await Promise.all(moves.map(([i, pid], k) => this.take(i, pid, k * 170)));
  }

  /** Le bâtiment change de niveau : l'ancien se soulève et s'en va, le nouveau est posé, de tout son poids. */
  async buildAnim(i: number, level: number): Promise<void> {
    this.lookAt(i, 7);
    await this.wait(APPROACH);
    await this.working(async () => {
      if (this.tiles.levelOf(i) > 0) await this.raze(i);
      this.tiles.setLevel(i, level);
      if (level > 0) {
        const heavy = level > 3;
        let hit = false;
        await this.tween(heavy ? 1200 : 1000, (k) => {
          // La chute, puis l'écrasement et deux rebonds de matière.
          const fall = span(k, 0, 0.42);
          const t = span(k, 0.42, 1);
          const squash = t ? Math.exp(-t * 5) * Math.cos(t * Math.PI * 4) * 0.26 : 0;
          this.tiles.shape(i, (1 + squash * 0.5) * Math.min(1, 0.7 + fall), (1 - squash) * Math.min(1, 0.7 + fall), (1 - ease.out(fall)) * -0.5, (1 - fall * fall) * 1.15);
          if (fall < 1 || hit) return;
          hit = true;
          this.dust.puff(this.tiles.lotAt(i, this.at), heavy ? 16 : 11, heavy ? 1.15 : 0.85);
          this.dip(i, 1.2);
        });
      }
      this.tiles.shape(i, 1, 1, 0);
    });
    await this.wait(420);
    this.rig.rest();
  }

  /** Une main enlève le bâtiment : il se tasse, se soulève et disparaît. */
  private raze(i: number): Promise<void> {
    return this.tween(420, (k) => {
      const lift = ease.in(span(k, 0.25, 1));
      const crouch = Math.sin(span(k, 0, 0.35) * Math.PI) * 0.12;
      const s = 1 - lift * 0.75;
      this.tiles.shape(i, s * (1 + crouch * 0.5), s * (1 - crouch), lift * 0.7, lift * 0.8);
    });
  }

  /** Le fourgon : la grille du Camp Est retombe derrière le pion. */
  async showCamp(pid: string): Promise<void> {
    this.lookAt(CAMP, 7.4);
    this.pawns.nudge(pid, -4);
    void this.visit(CAMP);
    await this.wait(1250);
    this.rig.rest();
  }

  /** Il sort : la grille se lève, le pion se redresse. */
  async release(pid: string): Promise<void> {
    void this.visit(CAMP);
    await this.wait(420);
    this.pawns.nudge(pid, 4.5);
    await this.wait(500);
  }

  /** Faillite : le pion tombe, ses bâtiments s'en vont, ses terrains passent au créancier ou se libèrent, un à un. */
  async bankrupt(pid: string, to: string | null, given: number[], freed: number[]): Promise<void> {
    const p = this.pawns.get(pid);
    if (p) this.shoot({ target: this.at.copy(p.mesh.position).multiplyScalar(0.96), dist: 7, pitch: 0.7, aperture: 0.7 }, 2.6);
    await this.wait(650);
    await this.pawns.topple(pid, this.play);
    this.rig.rest();
    const all = [...given, ...freed].sort((a, b) => a - b);
    await this.working(async () => {
      await Promise.all(
        all.map(async (i, k) => {
          await this.wait(k * 70);
          if (freed.includes(i) && this.tiles.levelOf(i) > 0) await this.raze(i).then(() => this.tiles.setLevel(i, 0));
          await this.take(i, given.includes(i) ? to : null);
        }),
      );
    });
  }

  /** Fin de partie : la caméra va au gagnant, qui saute de joie sous les confettis. */
  async celebrate(pid: string): Promise<void> {
    const p = this.pawns.get(pid);
    if (!p) return;
    this.setTurn(pid);
    const at = p.goal.clone();
    this.shoot({ target: at.clone().setY(at.y + 0.35), dist: 6.6, pitch: 0.5, yaw: at.x * 0.03, aperture: 0.9 }, 1.7);
    if (gentle()) return;
    await this.wait(700);
    this.confetti.burst(at.clone().setY(at.y + 0.6), 70);
    void this.wait(1500).then(() => this.confetti.burst(at.clone().setY(at.y + 0.8), 90));
    await this.pawns.cheer(pid, this.play);
    await this.wait(900);
    this.rig.rest(1.2);
  }

  /** Laptop à puce intégrée : seuls les pions, les dés, les cartes et les bâtiments portent encore une ombre. */
  protected override detail(low: boolean): void {
    this.island.detail(low);
    this.terrace.detail(low);
    this.tiles.detail(low);
    this.pawns.detail(low);
  }

  protected override dismantle(): void {
    this.pawns.dispose();
  }

  // --- Stage3D -----------------------------------------------------------------------------------

  protected pick(ray: THREE.Ray): number {
    this.plane.constant = -this.tiles.topOf(0);
    const hit = ray.intersectPlane(this.plane, this.at);
    return hit ? SPOTS.findIndex((s) => inPebble(hit.x - s.x, hit.z - s.y)) : -1;
  }

  protected highlight(zone: number): void {
    this.lit = zone;
  }

  protected override get living(): Living {
    const { sea, afloat } = this.island;
    return { surface: sea, things: [...afloat, this.pawns.breath] };
  }

  protected tick(dt: number, clock: number, life: number, slow: number): boolean {
    this.island.live(clock, life);
    this.terrace.live(slow);
    const f = 1 - Math.exp(-dt * 11);
    let busy = false;
    for (let i = 0; i < SPOTS.length; i++) {
      const theirs = this.shown !== null && this.view?.tiles[i]!.owner === this.shown;
      busy = this.tiles.warm(i, theirs ? 0.42 : i === this.selected || i === this.onSale ? 0.3 : i === this.lit ? 0.16 : 0, f) || busy;
    }
    if (this.tiles.touched && !this.acting) {
      this.tiles.touched = false;
      this.reshade();
    }
    busy = this.pawns.update(dt, clock, life) || busy;
    busy = this.dice.update(dt) || busy;
    busy = this.dust.update(dt) || busy;
    return this.confetti.update(dt) || busy;
  }
}
