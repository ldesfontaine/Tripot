import * as THREE from "three";
import { DAYS, type JView } from "@tripot/shared";
import { Bills } from "../common/three/bills.js";
import { Deck3D, coinGeometry, type DeckLook } from "../common/three/decks.js";
import { DiceCup } from "../common/three/dice-cup.js";
import { ease } from "../common/three/ease.js";
import { PawnTrack, type Stand } from "../common/three/pawn-track.js";
import { rod } from "../common/three/shapes.js";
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
  affaires: { title: "Affaires", back: "#f0c465", ink: "#2a1b2c", icon: "affaire" },
  malus: { title: "Tuiles", back: "#d3506a", ink: "#fdf4e3", icon: "malus" },
  bonus: { title: "Chance", back: "#7486dc", ink: "#fdf4e3", icon: "bonus" },
};

export class Calendar3D extends Stage3D {
  private readonly tiles: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];
  private readonly pawns: PawnTrack;
  private readonly dice: DiceCup;
  private readonly bills: Bills;
  private readonly decks = new Map<DeckName, Deck3D>();
  private readonly title: TitleBand;
  private readonly strokes: THREE.InstancedMesh;
  private readonly coins: THREE.InstancedMesh;
  private readonly glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private view: JView | null = null;
  private lit = -1;

  constructor(
    host: HTMLElement,
    private readonly me: string | null,
  ) {
    const x = PAD.w / 2 + 0.15;
    const z = PAD.h / 2 + 0.15;
    super(host, {
      shot: { target: new THREE.Vector3(0, 0, 0.1), pitch: 1.12, yaw: 0, aperture: 0.08 },
      corners: [-x, x].flatMap((cx) => [new THREE.Vector3(cx, 0, z + 0.15), new THREE.Vector3(cx, 0.2, -z - 0.1)]),
      radius: PAD.w / 2 + 3,
    });
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.scene.add(makeKitchen().group, makePad(padTexture(PAD, HEAD, CELL)));

    const atlas = dayAtlas(aniso);
    this.tiles = DAYS.map(({ d }) => {
      const m = new THREE.Mesh(dayGeometry(d), new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.72, emissive: 0xfff0d8, emissiveIntensity: 0 }));
      m.position.set(SPOTS[d]!.x, PAD.top, SPOTS[d]!.y);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      return m;
    });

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
    const o = new THREE.Object3D();
    for (let k = 0; k < COINS; k++) {
      const a = k * 2.4;
      const r = k % 7 === 0 ? 0.03 : 0.12 + ((k * 13) % 10) * 0.017;
      o.position.set(JAR.x + Math.cos(a) * r, JAR.y + 0.03 + Math.floor(k / 4) * 0.055 + (k % 4) * 0.012, JAR.z + Math.sin(a) * r);
      o.rotation.set(Math.sin(k * 3.1) * 0.35, k, Math.cos(k * 1.7) * 0.35);
      o.updateMatrix();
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

    this.pawns = new PawnTrack(this.scene, pawnGeometry, (pos, k, n) => this.standOf(pos, k, n));
    this.dice = new DiceCup(this.scene, 1, { ...DICE_ZONE, top: PAD.top });
    this.bills = new Bills(this.fx, "¤", { paper: "#e9e0f2", ink: "#5b2f78", accent: "#d3506a" });
    this.begin();
  }

  // --- État ------------------------------------------------------------------------------------

  sync(view: JView): void {
    this.view = view;
    this.pawns.sync(view.players, (p) => view.players.find((x) => x.id === p.id)!.left);
    const mine = view.players.find((p) => p.id === this.me);
    this.title.draw(mine?.month ?? view.month, view.settings.months);
    this.cross(mine && !mine.finished ? mine.pos : 0);
    this.setPot(view.pot);
    this.setTurn(view.ended ? null : (view.players[view.turn]?.id ?? null));
    this.wake();
  }

  setTurn(pid: string | null): void {
    this.pawns.setTurn(pid, this.view?.players.find((p) => p.id === pid)?.color);
  }

  setPot(pot: number): void {
    this.coins.count = pot > 0 ? Math.min(COINS, 3 + Math.floor(pot / 8)) : 0;
  }

  /** Barre les jours avant `day`, deux coups de crayon chacun. */
  private cross(day: number): void {
    const o = new THREE.Object3D();
    const long = Math.hypot(TILE.w, TILE.h) * 0.66;
    for (let d = 1; d < day; d++)
      [1, -1].forEach((s, k) => {
        o.position.set(SPOTS[d]!.x, TOP + 0.004, SPOTS[d]!.y);
        o.rotation.set(Math.PI / 2, s * (Math.atan2(TILE.w, TILE.h) + Math.sin(d * 5.3 + k) * 0.07), 0, "YXZ");
        o.scale.set(1, long * (0.92 + Math.sin(d * 3.7 + k) * 0.06), 0.22);
        o.updateMatrix();
        this.strokes.setMatrixAt((d - 1) * 2 + k, o.matrix);
      });
    this.strokes.count = Math.max(0, day - 1) * 2;
    this.strokes.instanceMatrix.needsUpdate = true;
  }

  portrait(pid: string): HTMLCanvasElement | null {
    const p = this.pawns.get(pid);
    return p ? this.portraitOf(p.mesh) : null;
  }

  private standOf(pos: number, k: number, n: number): Stand {
    const { x, y } = SPOTS[pos]!;
    const row = Math.min(3, n);
    const dx = n === 1 ? 0.12 : 0.5 - (k % 3) * (0.86 / Math.max(1, row - 1));
    return { at: new THREE.Vector3(x + dx, TOP, y + 0.02 + (n > 3 ? Math.floor(k / 3) * 0.3 - 0.12 : 0)), scale: n > 3 ? 0.82 : n > 1 ? 1 : 1.2 };
  }

  // --- Animations ----------------------------------------------------------------------------------

  /** De jour en jour ; fin de mois : grand saut jusqu'au début. */
  async moveToken(pid: string, from: number, to: number): Promise<void> {
    const follow = (at: THREE.Vector3) => this.shoot({ target: new THREE.Vector3(at.x * 0.88, 0.1, at.z * 0.85), dist: 12, pitch: 0.88, yaw: at.x * 0.015, aperture: 0.65 }, 3);
    if (to === 0) await this.pawns.fly(pid, 0, this.play, { ms: 1600, height: 2, follow });
    else {
      const dir = Math.sign(to - from);
      const path = Array.from({ length: Math.abs(to - from) }, (_, k) => from + dir * (k + 1));
      await this.pawns.walk(pid, path, this.play, { hop: path.length > 10 ? 190 : 350, follow, landed: (d) => this.dip(d) });
    }
    await this.wait(240);
    this.rig.rest();
  }

  private dip(d: number): void {
    const m = this.tiles[d]!;
    void this.tween(380, (k) => (m.position.y = PAD.top - Math.sin(k * Math.PI) * (1 - k) * 0.06));
  }

  private get zone(): THREE.Vector3 {
    return new THREE.Vector3(DICE_ZONE.x, PAD.top + 0.2, DICE_ZONE.z);
  }

  startShake(): void {
    this.dice.shake();
    this.shoot({ target: this.zone, dist: 9.5, pitch: 0.74, aperture: 0.8 }, 2.2);
    this.wake();
  }

  async showDie(value: number): Promise<void> {
    this.shoot({ target: this.zone, dist: 8.4, pitch: 0.9, aperture: 0.8 }, 2);
    await this.dice.throwTo([value], this.play);
    await this.wait(480);
    this.rig.rest();
  }

  /** Billets entre joueurs ; null : la banque (la pile de courrier), ou le bocal si `pot`. */
  async pay(moves: { from: string | null; to: string | null }[], amount: number, pot: boolean): Promise<void> {
    const bank = new THREE.Vector3(-PAD.w / 2 - 1.1, 0.35, 0.9);
    const jar = JAR.clone().setY(PAD.top + 1.05);
    const at = (id: string | null) => (id ? this.pawns.get(id)?.mesh.position.clone().setY(TOP + 0.45) : undefined) ?? (pot ? jar : bank);
    const each = Math.max(1, Math.min(8, 1 + Math.floor(amount / 180)) / moves.length) | 0;
    const flights = moves.slice(0, 5).map((m) => this.bills.flight(at(m.from), at(m.to), each, 1.3));
    await this.tween(1050 + each * 60, (k) => flights.forEach((f) => f(k)));
  }

  async drawCard(deck: DeckName): Promise<void> {
    const d = this.decks.get(deck)!;
    this.shoot({ target: d.group.position.clone().setY(0.5), dist: 9.5, pitch: 0.9, aperture: 0.7 }, 2.2);
    await this.tween(900, (k) => d.lift(k));
    this.rig.rest();
  }

  async pulseDay(d: number, color = 0xd96542): Promise<void> {
    this.glow.position.set(SPOTS[d]!.x, TOP + 0.012, SPOTS[d]!.y);
    this.glow.material.color.set(color);
    this.glow.visible = true;
    await this.tween(800, (k) => (this.glow.material.opacity = 0.55 * (1 - ease.out(k))));
    this.glow.visible = false;
  }

  // --- Stage3D ----------------------------------------------------------------------------------------

  protected pick(ray: THREE.Ray): number {
    const hit = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -TOP), new THREE.Vector3());
    return hit ? SPOTS.findIndex((s) => Math.abs(hit.x - s.x) < TILE.w / 2 && Math.abs(hit.z - s.y) < TILE.h / 2) : -1;
  }

  protected highlight(zone: number): void {
    this.lit = zone;
  }

  protected tick(dt: number, now: number): void {
    const f = 1 - Math.exp(-dt * 11);
    this.tiles.forEach((t, d) => {
      const goal = d === this.lit ? 1 : 0;
      t.material.emissiveIntensity += (goal * 0.1 - t.material.emissiveIntensity) * f;
    });
    this.pawns.update(now);
    this.dice.update(dt);
  }

  protected get animating(): boolean {
    return this.dice.shaking;
  }
}
