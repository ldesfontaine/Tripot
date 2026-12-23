import * as THREE from "three";
import { DAYS, JourDePaie, type JView } from "@tripot/shared";
import { Bills } from "../common/three/bills.js";
import { Deck3D, coinGeometry, type DeckLook } from "../common/three/decks.js";
import { gentle } from "../common/prefs.js";
import { DiceCup } from "../common/three/dice-cup.js";
import { ease, span } from "../common/three/ease.js";
import { Confetti, Dust } from "../common/three/motes.js";
import { pieceMaterial, tinted, type Pieces } from "../common/three/pieces.js";
import { PawnTrack, type Stand } from "../common/three/pawn-track.js";
import { assemble, box, paint, rod } from "../common/three/shapes.js";
import { Stage3D } from "../common/three/stage3d.js";
import { TitleBand, dayAtlas, dayGeometry, dayIcon, padTexture } from "./scene/days.js";
import { makeJar, makeKitchen, makePad } from "./scene/kitchen.js";
import { CELL, DECKS, DICE_ZONE, HEAD, JAR, PAD, SPOTS, TILE, TITLE } from "./scene/layout.js";
import { pawnGeometry } from "./scene/pawns.js";

/*
 * Le calendrier de Jour de paie, posé sur la table de la cuisine : trente et un cartons, les quatre
 * pioches en marge du titre, la piste du dé dans les cases vides, le bocal de la cagnotte. Les jours
 * déjà vécus par le joueur local sont barrés au crayon rouge.
 */

export type DeckName = (typeof DECKS)[number]["deck"];
const COINS = 34;
const TOP = PAD.top + TILE.top;

const DECK_LOOKS: Record<DeckName, Omit<DeckLook, "motif"> & { icon: "courrier" | "affaire" | "malus" | "bonus" }> = {
  courrier: { title: "Courrier", back: "#c6cbee", ink: "#2a1b2c", icon: "courrier" },
  affaires: { title: JourDePaie.NAMES.dealDeck, back: "#f0c465", ink: "#2a1b2c", icon: "affaire" },
  malus: { title: JourDePaie.NAMES.event, back: "#d3506a", ink: "#fdf4e3", icon: "malus" },
  bonus: { title: JourDePaie.NAMES.event, back: "#7486dc", ink: "#fdf4e3", icon: "bonus" },
};

export class Calendar3D extends Stage3D {
  private readonly tiles: THREE.BatchedMesh;
  /** Lueur du survol, hauteur et retournement de chaque jour. */
  private readonly glows = new Float32Array(DAYS.length);
  private readonly lifts = new Float32Array(DAYS.length);
  private readonly turns = new Float32Array(DAYS.length);
  private readonly pawns: PawnTrack;
  private readonly dice: DiceCup;
  private readonly bills: Bills;
  private readonly decks = new Map<DeckName, Deck3D>();
  private readonly title: TitleBand;
  private readonly strokes: THREE.InstancedMesh;
  private readonly coins: THREE.InstancedMesh;
  private readonly glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly piles: THREE.Matrix4[] = [];
  /** Plateau peint : vraies règles, ou règles maison. */
  private house = false;
  private readonly letter: THREE.Mesh;
  private readonly dust: Dust;
  private readonly confetti: Confetti;
  private readonly o = new THREE.Object3D();
  private readonly c = new THREE.Color();
  private readonly at = new THREE.Vector3();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TOP);
  private view: JView | null = null;
  private lit = -1;
  /** Jours déjà barrés, et ceux que le crayon est en train de barrer. */
  private crossed = 0;
  private pencil = 0;

  constructor(
    host: HTMLElement,
    private readonly me: string | null,
    pieces: Pieces | null = null,
  ) {
    const x = PAD.w / 2 + 0.15;
    const z = PAD.h / 2 + 0.15;
    super(host, {
      shot: { target: new THREE.Vector3(0, 0, 0.1), pitch: 1.12, yaw: 0, aperture: 0.08 },
      corners: [-x, x].flatMap((cx) => [new THREE.Vector3(cx, 0, z + 0.15), new THREE.Vector3(cx, 0.2, -z - 0.1)]),
      radius: PAD.w / 2 + 3,
      alive: false,
      // Matin clair dans la cuisine : lumière de fenêtre, presque blanche.
      mood: { key: 0xfff0d6, power: 2.7, rim: 0xc6d6f2, rimPower: 0.7, ambient: 1, room: 0x4a4542, back: 0x2a2624 },
    });
    const aniso = this.aniso();
    this.scene.add(makeKitchen().group, makePad(padTexture(PAD, HEAD, CELL)));

    const days = DAYS.map(({ d }) => dayGeometry(d));
    const size = (f: (g: THREE.BufferGeometry) => number) => days.reduce((a, g) => a + f(g), 0);
    this.tiles = new THREE.BatchedMesh(days.length, size((g) => g.attributes.position!.count), size((g) => g.index?.count ?? 0) || undefined, new THREE.MeshStandardMaterial({ map: dayAtlas(aniso, DAYS), roughness: 0.72 }));
    for (const g of days) {
      this.tiles.addInstance(this.tiles.addGeometry(g));
      g.dispose();
    }
    this.tiles.sortObjects = this.tiles.perObjectFrustumCulled = this.tiles.frustumCulled = false;
    this.tiles.castShadow = this.tiles.receiveShadow = true;
    this.scene.add(this.tiles);
    DAYS.forEach((_, d) => this.lay(d));

    this.title = new TitleBand(aniso);
    const band = new THREE.Mesh(new THREE.PlaneGeometry(TITLE.w, TITLE.h), new THREE.MeshStandardMaterial({ map: this.title.texture, transparent: true, roughness: 0.9 }));
    band.rotation.x = -Math.PI / 2;
    band.position.set(TITLE.x, PAD.top + 0.004, TITLE.z);
    band.receiveShadow = true;
    this.scene.add(band);

    DECKS.forEach(({ deck, at }, k) => {
      const { icon, ...look } = DECK_LOOKS[deck];
      const d = new Deck3D({ ...look, motif: (g) => dayIcon(g, icon, look.back) }, at, [0.04, -0.03, 0.02, -0.05][k]!, aniso);
      this.decks.set(deck, d);
      this.scene.add(d.group);
    });

    // Deux traits de crayon par jour vécu.
    this.strokes = new THREE.InstancedMesh(rod(0.022, 1, 6), new THREE.MeshStandardMaterial({ color: 0xb3262e, roughness: 0.95 }), 62);
    this.strokes.count = 0;
    this.strokes.frustumCulled = false;
    this.scene.add(this.strokes);

    const jar = makeJar();
    jar.position.copy(JAR);
    this.coins = new THREE.InstancedMesh(coinGeometry(), new THREE.MeshStandardMaterial({ color: 0xf0b84e, metalness: 0.45, roughness: 0.32 }), COINS);
    const { o } = this;
    for (let k = 0; k < COINS; k++) {
      const a = k * 2.4;
      const r = k % 7 === 0 ? 0.03 : 0.12 + ((k * 13) % 10) * 0.017;
      o.position.set(JAR.x + Math.cos(a) * r, JAR.y + 0.03 + Math.floor(k / 4) * 0.055 + (k % 4) * 0.012, JAR.z + Math.sin(a) * r);
      o.rotation.set(Math.sin(k * 3.1) * 0.35, k, Math.cos(k * 1.7) * 0.35);
      o.updateMatrix();
      this.piles.push(o.matrix.clone());
      this.coins.setMatrixAt(k, o.matrix);
    }
    this.coins.count = 0;
    this.coins.frustumCulled = false;
    this.coins.castShadow = true;
    this.scene.add(this.coins, jar);

    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(TILE.w, TILE.h), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    this.glow.rotation.x = -Math.PI / 2;
    this.glow.visible = false;
    this.scene.add(this.glow);

    // Une enveloppe, pour les factures qui rejoignent leur destinataire.
    this.letter = new THREE.Mesh(letterGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
    this.letter.castShadow = true;
    this.letter.visible = false;
    this.fx.add(this.letter);
    this.dust = new Dust(this.fx);
    this.confetti = new Confetti(this.fx);

    this.pawns = new PawnTrack(
      this.scene,
      (kind, color, low) => {
        const m = pieces?.pawns[kind % pieces.pawns.length];
        return m ? tinted(low ? m.low : m.high, color) : pawnGeometry(kind, color);
      },
      (pos, k, n) => this.standOf(pos, k, n),
      pieces ? pieceMaterial(0.34, 0.9) : undefined,
    );
    this.dice = new DiceCup(this.scene, 1, { ...DICE_ZONE, top: PAD.top }, pieces?.die);
    this.bills = new Bills(this.fx, "¤", { paper: "#e9e0f2", ink: "#5b2f78", accent: "#d3506a" });
    this.begin();
  }

  protected get movers(): THREE.Object3D[] {
    return [this.pawns.mover, this.dice.mover, this.bills.mover, this.letter, this.coins, ...[...this.decks.values()].map((d) => d.flyer)];
  }

  // --- État ------------------------------------------------------------------------------------

  sync(view: JView): void {
    this.view = view;
    this.setHouse(view.settings.houseRules);
    this.pawns.sync(view.players, (p) => view.players.find((x) => x.id === p.id)!.left);
    const mine = view.players.find((p) => p.id === this.me);
    this.title.draw(mine?.month ?? view.month, view.settings.months);
    this.crossed = this.pencil = mine && !mine.finished ? Math.max(0, mine.pos - 1) : 0;
    this.cross();
    this.coins.count = this.coinsFor(view.pot);
    this.setTurn(view.ended ? null : (view.players[view.turn]?.id ?? null));
    this.wake();
  }

  setTurn(pid: string | null): void {
    this.pawns.setTurn(pid, this.view?.players.find((p) => p.id === pid)?.color);
    this.wake();
  }

  private coinsFor(pot: number): number {
    return pot > 0 ? Math.min(COINS, 3 + Math.floor(pot / 75)) : 0;
  }

  private aniso(): number {
    return Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
  }

  /** Les règles maison ont leurs cases et leurs évènements : on repeint les jours, on sort ou on range leurs deux pioches. */
  private setHouse(house: boolean): void {
    for (const deck of ["malus", "bonus"] as const) this.decks.get(deck)!.group.visible = house;
    if (house === this.house) return;
    this.house = house;
    const m = this.tiles.material as THREE.MeshStandardMaterial;
    m.map?.dispose();
    m.map = dayAtlas(this.aniso(), JourDePaie.daysOf(house));
  }

  /** La cagnotte change : les pièces tombent une à une dans le bocal. */
  setPot(pot: number): void {
    const from = this.coins.count;
    const to = this.coinsFor(pot);
    this.coins.count = to;
    if (to <= from) return;
    void this.tween(520 + (to - from) * 40, (k) => {
      for (let c = from; c < to; c++) {
        const start = ((c - from) / (to - from)) * 0.6;
        const t = span(k, start, start + 0.4);
        this.o.matrix.copy(this.piles[c]!);
        this.o.matrix.elements[13]! += (1 - ease.drop(t)) * 1.5 + (t ? 0 : 60);
        this.coins.setMatrixAt(c, this.o.matrix);
      }
      this.coins.instanceMatrix.needsUpdate = true;
    });
  }

  /** Pose le carton du jour `d` : sa hauteur, son retournement, sa lueur. */
  private lay(d: number): void {
    const { o } = this;
    const a = this.turns[d]!;
    const half = TILE.top / 2;
    // Il tourne autour de son milieu, assez haut pour ne pas toucher ses voisins.
    const up = Math.abs(Math.sin(a)) * TILE.h * 0.5;
    o.rotation.set(a, 0, 0, "XYZ");
    o.scale.setScalar(1);
    o.position.set(SPOTS[d]!.x, PAD.top + half + this.lifts[d]! + up - Math.cos(a) * half, SPOTS[d]!.y - Math.sin(a) * half);
    o.updateMatrix();
    this.tiles.setMatrixAt(d, o.matrix);
    this.tiles.setColorAt(d, this.c.setScalar(1 + this.glows[d]! * 0.16));
  }

  /** Barre les jours vécus, deux coups de crayon chacun ; un nombre à virgule laisse le dernier trait en cours. */
  private cross(): void {
    const { o } = this;
    const long = Math.hypot(TILE.w, TILE.h) * 0.66;
    const last = Math.ceil(this.pencil);
    for (let d = 1; d <= last; d++) {
      const drawn = Math.min(1, this.pencil - (d - 1));
      for (let k = 0; k < 2; k++) {
        const s = k ? -1 : 1;
        const t = ease.inOutSine(span(drawn, k * 0.5, k * 0.5 + 0.5));
        const turn = s * (Math.atan2(TILE.w, TILE.h) + Math.sin(d * 5.3 + k) * 0.07);
        const full = long * (0.92 + Math.sin(d * 3.7 + k) * 0.06);
        // Le trait s'allonge depuis le haut du carton.
        const back = (full * (t - 1)) / 2;
        o.position.set(SPOTS[d]!.x + Math.sin(turn) * back, TOP + 0.004, SPOTS[d]!.y + Math.cos(turn) * back);
        o.rotation.set(Math.PI / 2, turn, 0, "YXZ");
        o.scale.set(t ? 1 : 0, Math.max(0.001, full * t), 0.22);
        o.updateMatrix();
        this.strokes.setMatrixAt((d - 1) * 2 + k, o.matrix);
      }
    }
    this.strokes.count = last * 2;
    this.strokes.instanceMatrix.needsUpdate = true;
  }

  /** Mon pion quitte un jour : le crayon le barre derrière lui. */
  private strike(day: number): void {
    if (day <= this.crossed) return;
    const from = this.crossed;
    this.crossed = day;
    void this.tween(420 * (day - from), (k) => {
      this.pencil = Math.max(this.pencil, from + (day - from) * k);
      this.cross();
    });
  }

  portrait(pid: string): HTMLCanvasElement | null {
    const p = this.pawns.get(pid);
    return p ? this.portraitOf(p.mesh) : null;
  }

  private standOf(pos: number, k: number, n: number): Stand {
    const { x, y } = SPOTS[pos]!;
    const row = Math.min(3, n);
    // Seul, il se tient à droite, plutôt sur le dessin que sur le nom de la case.
    const dx = n === 1 ? 0.24 : 0.5 - (k % 3) * (0.86 / Math.max(1, row - 1));
    return { at: new THREE.Vector3(x + dx, TOP, y + (n === 1 ? -0.1 : 0.02) + (n > 3 ? Math.floor(k / 3) * 0.3 - 0.12 : 0)), scale: n > 3 ? 0.82 : n > 1 ? 1 : 1.2 };
  }

  // --- Animations ----------------------------------------------------------------------------------

  private readonly follow = (at: THREE.Vector3, first: boolean): void => {
    if (first) this.shoot({ target: this.at.set(at.x * 0.88, 0.1, at.z * 0.85), dist: 12, pitch: 0.88, yaw: at.x * 0.015, aperture: 0.65 }, 2.7);
    else this.rig.aim(at.x * 0.88, 0.1, at.z * 0.85);
  };

  /** De jour en jour ; fin de mois : grand saut jusqu'au début. */
  async moveToken(pid: string, from: number, to: number): Promise<void> {
    const forward = pid === this.me && to > from;
    const landed = (d: number, last: boolean) => {
      this.dip(d, last ? 1.5 : 1);
      if (forward) this.strike(d - 1);
      if (last) this.dust.puff(this.pawns.get(pid)!.mesh.position, 6, 0.55, 0xf3e3c6);
    };
    // La caméra le trouve d'abord : le premier bond ne se joue pas de loin.
    const pawn = this.pawns.get(pid);
    if (pawn) this.follow(pawn.mesh.position, true);
    await this.wait(300);
    if (to === 0) {
      await this.pawns.fly(pid, 0, this.play, { ms: 1750, height: 1.8, follow: this.follow, landed });
      if (pid === this.me) void this.rubOut();
    } else {
      const dir = Math.sign(to - from);
      const path = Array.from({ length: Math.abs(to - from) }, (_, k) => from + dir * (k + 1));
      await this.pawns.walk(pid, path, this.play, { hop: path.length > 10 ? 200 : 350, follow: this.follow, landed });
    }
    await this.wait(320);
    this.rig.rest();
  }

  /** Changement d'heure : tous les pions reculent ensemble. */
  async stepBack(moves: { p: string; from: number; to: number }[]): Promise<void> {
    const still = () => {};
    await Promise.all(
      moves.map((m) =>
        this.pawns.walk(m.p, Array.from({ length: m.from - m.to }, (_, k) => m.from - k - 1), this.play, {
          hop: 420,
          follow: still,
          landed: (d) => this.dip(d, 1),
        }),
      ),
    );
    await this.wait(200);
  }

  /** Le carton s'enfonce sous le poids du pion, puis remonte un rien trop haut. */
  private dip(d: number, force: number): void {
    void this.tween(480, (k) => {
      this.lifts[d] = -Math.sin(k * Math.PI * 2) * (1 - k) ** 1.6 * 0.045 * force;
      this.lay(d);
    });
  }

  /** Mon mois recommence : les traits de crayon s'effacent, du dernier au premier. */
  private async rubOut(): Promise<void> {
    const from = this.crossed;
    this.crossed = 0;
    await this.tween(700, (k) => {
      this.pencil = from * (1 - ease.inOutSine(k));
      this.cross();
    });
  }

  /** Nouveau mois : les jours se retournent en vague, de coin en coin, et le titre change au passage. */
  async turnPage(month: number, months: number): Promise<void> {
    if (gentle()) return void this.title.draw(month, months);
    const { x, z } = { x: PAD.w, z: PAD.h };
    const start = SPOTS.map((s) => ((s.x / x + 0.5) * 0.62 + (s.y / z + 0.5) * 0.38) * 0.62);
    const held = new Set(this.view?.players.filter((p) => !p.left).map((p) => p.pos));
    let done = false;
    this.mover(this.tiles, true);
    await this.tween(1900, (k) => {
      for (let d = 0; d < SPOTS.length; d++) {
        const t = span(k, start[d]!, start[d]! + 0.38);
        const wave = Math.sin(t * Math.PI);
        // Un carton occupé ne se retourne pas : il se soulève à peine.
        this.turns[d] = held.has(d) || d === 0 ? 0 : ease.inOut(t) * Math.PI * 2;
        this.lifts[d] = wave * (held.has(d) || d === 0 ? 0 : 0.12);
        this.lay(d);
      }
      if (k < 0.4 || done) return;
      done = true;
      this.title.draw(month, months);
    });
    this.turns.fill(0);
    this.lifts.fill(0);
    DAYS.forEach((_, d) => this.lay(d));
    this.mover(this.tiles, false);
  }

  private get zone(): THREE.Vector3 {
    return this.at.set(DICE_ZONE.x, PAD.top + 0.2, DICE_ZONE.z);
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
    this.shoot({ target: this.zone, dist: 9.5, pitch: 0.76, aperture: 0.8 }, 2.2);
    this.wake();
  }

  async showDie(value: number): Promise<void> {
    this.shoot({ target: this.zone, dist: 8.4, pitch: 0.92, aperture: 0.8 }, 1.8);
    await this.dice.throwTo([value], this.play);
    await this.wait(360);
    this.rig.rest();
  }

  /** Billets entre joueurs ; null : la banque (la pile de courrier), ou le bocal si `pot` ; `paid` : l'argent est arrivé. */
  async pay(moves: { from: string | null; to: string | null }[], amount: number, pot: boolean, paid: () => void = () => {}): Promise<void> {
    const at = (id: string | null) => {
      const p = id ? this.pawns.get(id) : undefined;
      if (p) return p.mesh.position.clone().setY(p.ground + 0.42);
      return pot ? JAR.clone().setY(PAD.top + 0.95) : new THREE.Vector3(-PAD.w / 2 - 1.1, 0.35, 0.9);
    };
    const each = Math.max(1, Math.min(8, 1 + Math.floor(amount / 180)) / moves.length) | 0;
    let first = true;
    const flights = moves.slice(0, 5).map((m) => {
      if (m.from) this.pawns.nudge(m.from, -2.2);
      return this.bills.flight(at(m.from), at(m.to), each, 1.15, () => {
        if (m.to) this.pawns.nudge(m.to, 1.8);
        if (first) paid();
        first = false;
      });
    });
    await this.tween(1250 + each * 70, (k) => {
      for (const f of flights) f(k);
    });
  }

  /** La carte quitte le paquet et vient devant l'objectif ; la carte lisible prend sa place. */
  async drawCard(deck: DeckName): Promise<void> {
    const d = this.decks.get(deck)!;
    if (gentle()) return;
    this.shoot({ target: this.at.copy(d.group.position).setY(0.5), dist: 10.5, pitch: 0.95, aperture: 0.7 }, 2);
    const near = this.cardDistance();
    let up = 0;
    this.held = () => d.lift(up, this.camera, near);
    await this.tween(1200, (k) => {
      up = k;
      this.focus = THREE.MathUtils.lerp(this.rig.focusDistance, near, ease.inOutSine(k));
    });
    void this.tween(200, (k) => {
      if (k < 1) return;
      this.held = null;
      d.put();
      this.focus = null;
    });
  }

  /** Une facture : l'enveloppe quitte la pioche et rejoint son destinataire. */
  async deliver(pid: string): Promise<void> {
    const p = this.pawns.get(pid);
    const { letter } = this;
    if (!p || gentle()) return;
    const from = this.decks.get("courrier")!.group.position;
    const to = p.mesh.position.clone().setY(p.ground + 0.3);
    await this.tween(1250, (k) => {
      const t = ease.inOutSine(k);
      letter.visible = k < 1;
      letter.position.lerpVectors(from, to, t);
      letter.position.y += 0.3 * (1 - t) + 4 * k * (1 - k) * 1.05;
      letter.rotation.set(0.35 * Math.sin(k * 7), Math.sin(k * 3.4) * 0.9, 0.3 * Math.cos(k * 6));
      letter.scale.setScalar(1.9 * Math.min(1, k * 6) * Math.min(1, (1 - k) * 5 + 0.15));
    });
    this.pawns.nudge(pid, -3.4);
    void this.pulseDay(p.pos, 0x8c9cff);
    await this.wait(300);
  }

  async pulseDay(d: number, color = 0xd96542): Promise<void> {
    this.glow.position.set(SPOTS[d]!.x, TOP + 0.012, SPOTS[d]!.y);
    this.glow.material.color.set(color);
    this.glow.visible = true;
    await this.tween(900, (k) => {
      this.glow.material.opacity = 0.5 * Math.sin(Math.min(1, k * 4) * (Math.PI / 2)) * (1 - ease.inOutSine(k));
      this.glow.scale.setScalar(1 + ease.out(k) * 0.12);
    });
    this.glow.visible = false;
  }

  /** Fin de partie : la caméra va au gagnant, qui saute de joie sous les confettis. */
  async celebrate(pid: string): Promise<void> {
    const p = this.pawns.get(pid);
    if (!p) return;
    this.setTurn(pid);
    const at = p.goal.clone();
    this.shoot({ target: at.clone().setY(at.y + 0.35), dist: 7.6, pitch: 0.55, yaw: at.x * 0.03, aperture: 0.9 }, 1.7);
    if (gentle()) return;
    await this.wait(700);
    this.confetti.burst(at.clone().setY(at.y + 0.6), 70);
    void this.wait(1500).then(() => this.confetti.burst(at.clone().setY(at.y + 0.8), 90));
    await this.pawns.cheer(pid, this.play);
    await this.wait(900);
    this.rig.rest(1.2);
  }

  /** Cran bas : des pions plus légers. */
  protected override detail(low: boolean): void {
    this.pawns.detail(low);
  }

  protected override dismantle(): void {
    this.pawns.dispose();
  }

  // --- Stage3D ----------------------------------------------------------------------------------------

  protected pick(ray: THREE.Ray): number {
    const hit = ray.intersectPlane(this.plane, this.at);
    return hit ? SPOTS.findIndex((s) => Math.abs(hit.x - s.x) < TILE.w / 2 && Math.abs(hit.z - s.y) < TILE.h / 2) : -1;
  }

  protected highlight(zone: number): void {
    this.lit = zone;
  }

  protected tick(dt: number, clock: number, life: number): boolean {
    const f = 1 - Math.exp(-dt * 11);
    let busy = false;
    for (let d = 0; d < this.glows.length; d++) {
      const goal = d === this.lit ? 1 : 0;
      const g = this.glows[d]!;
      if (Math.abs(goal - g) < 0.01) continue;
      this.glows[d] = g + (goal - g) * f;
      this.lay(d);
      busy = true;
    }
    busy = this.pawns.update(dt, clock, life) || busy;
    busy = this.dice.update(dt) || busy;
    busy = this.dust.update(dt) || busy;
    return this.confetti.update(dt) || busy;
  }
}

/** Petite enveloppe, rabat et timbre. */
function letterGeometry(): THREE.BufferGeometry {
  return assemble([
    paint(box(0.62, 0.03, 0.4, 0.01), 0xf6ead4),
    paint(new THREE.CylinderGeometry(0.235, 0.235, 0.006, 3, 1), 0xe2cfae, [0, 0.018, -0.082], [0, Math.PI, 0], [1.28, 1, 0.62]),
    paint(box(0.09, 0.006, 0.11, 0.002), 0xd3506a, [0.23, 0.017, 0.11]),
  ]);
}
