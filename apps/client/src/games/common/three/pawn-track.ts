import * as THREE from "three";
import { sfx } from "../../../sound.js";
import { gentle } from "../prefs.js";
import { Contacts } from "./contact.js";
import type { TweenFn } from "./dice-cup.js";
import { clamp01, ease, lerp, span } from "./ease.js";

/*
 * Les pions d'un plateau : création, rangement sur les cases, bonds et vols, cercle du tour. Un pion a
 * du poids : il se tasse avant de partir, s'étire en l'air, s'écrase un peu en touchant et rebondit.
 */

export interface Pawn {
  mesh: THREE.Mesh;
  pos: number;
  moving: boolean;
  /** Place où il se range, rejointe en glissant. */
  goal: THREE.Vector3;
  /** Taille voulue, et taille affichée qui y glisse. */
  size: number;
  shown: number;
  /** Écrasement (ressort) : 0 au repos, négatif quand il se tasse. */
  squash: number;
  spring: number;
  /** Sol sous le pion : son ombre et le cercle du tour y restent. */
  ground: number;
}

export interface Stand {
  at: THREE.Vector3;
  scale: number;
}

interface TrackPlayer {
  id: string;
  color: number;
  pos: number;
}

export interface WalkOptions {
  /** Durée d'un bond (ms). */
  hop: number;
  /** La caméra suit le pion : départ, puis chaque point du trajet. */
  follow: (at: THREE.Vector3, first: boolean) => void;
  /** Fait vivre la case touchée. */
  landed: (pos: number, last: boolean) => void;
}

/** Ressort de l'écrasement : pulsation (rad/s) et amortissement. */
const STIFF = 27;
const DAMP = 0.34;
/** Part du bond passée au sol, à se tasser. */
const CROUCH = 0.2;

export class PawnTrack {
  private readonly pawns = new Map<string, Pawn>();
  private readonly order: Pawn[] = [];
  private readonly looks: { color: number; high: THREE.BufferGeometry; low: THREE.BufferGeometry | null }[] = [];
  private low = false;
  private readonly halo: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly contacts: Contacts;
  /** Pion entouré, et celui qui doit l'être : le cercle se ferme sur l'un, s'ouvre sur l'autre. */
  private ringed: Pawn | null = null;
  private wanted: Pawn | null = null;
  private readonly tint = new THREE.Color(0xffffff);
  private open = 0;
  private readonly group = new THREE.Group();
  private readonly v = new THREE.Vector3();

  constructor(
    parent: THREE.Object3D,
    /** Le pion n° `kind` à la couleur du joueur ; `low` : sa version allégée, s'il en a une. */
    private readonly model: (kind: number, color: number, low: boolean) => THREE.BufferGeometry,
    /** Place du k-ième pion sur n, sur une case. */
    private readonly place: (pos: number, k: number, n: number) => Stand,
    private readonly material: THREE.Material = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide }),
  ) {
    this.halo = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.305, 56), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.92 }));
    this.halo.rotation.x = -Math.PI / 2;
    this.halo.visible = false;
    this.halo.renderOrder = 2;
    this.contacts = new Contacts(parent, 6, true);
    parent.add(this.halo, this.group);
  }

  /** À confier aux ombres mobiles. */
  get mover(): THREE.Object3D {
    return this.group;
  }

  sync(players: readonly TrackPlayer[], out: (p: TrackPlayer) => boolean): void {
    let fresh = false;
    players.forEach((p, k) => {
      let pawn = this.pawns.get(p.id);
      if (!pawn) {
        this.looks[k] = { color: p.color, high: this.model(k, p.color, false), low: null };
        const mesh = new THREE.Mesh(this.looks[k]!.high, this.material);
        mesh.castShadow = true;
        this.group.add(mesh);
        pawn = { mesh, pos: p.pos, moving: false, goal: new THREE.Vector3(), size: 1, shown: 1, squash: 0, spring: 0, ground: 0 };
        this.pawns.set(p.id, pawn);
        this.order.push(pawn);
        fresh = true;
        this.detail(this.low);
      }
      pawn.mesh.visible = !out(p);
      // Une vue sans déplacement joué (retour, reprise) : il est déjà ailleurs.
      if (pawn.pos !== p.pos) fresh = true;
      pawn.pos = p.pos;
    });
    this.restack(fresh);
  }

  /** Cran bas : des pions plus légers. */
  detail(low: boolean): void {
    this.low = low;
    this.looks.forEach((l, k) => {
      const pawn = this.order[k];
      if (low) l.low ??= this.model(k, l.color, true);
      if (pawn) pawn.mesh.geometry = low ? l.low! : l.high;
    });
  }

  dispose(): void {
    for (const l of this.looks) {
      l.high.dispose();
      l.low?.dispose();
    }
  }

  get(pid: string): Pawn | undefined {
    return this.pawns.get(pid);
  }

  setTurn(pid: string | null, color = 0xffffff): void {
    this.wanted = pid ? (this.pawns.get(pid) ?? null) : null;
    this.tint.set(color).lerp(WHITE, 0.35);
  }

  private stand(pid: string, pos: number): Stand {
    let k = 0;
    let n = 0;
    for (const [id, p] of this.pawns) {
      if (id !== pid && (p.pos !== pos || p.moving || !p.mesh.visible)) continue;
      if (id === pid) k = n;
      n++;
    }
    return this.place(pos, k, n);
  }

  /** Chacun rejoint sa place ; `now` : sans glisser. */
  restack(now = false): void {
    for (const [id, p] of this.pawns) {
      if (p.moving) continue;
      const s = this.stand(id, p.pos);
      p.goal.copy(s.at);
      p.size = s.scale;
      p.ground = s.at.y;
      if (!now) continue;
      p.mesh.position.copy(s.at);
      p.shown = s.scale;
      p.squash = p.spring = 0;
    }
  }

  /** Coup reçu par le pion : vers le bas s'il est négatif. */
  nudge(pid: string, force: number): void {
    const p = this.pawns.get(pid);
    if (p) p.spring += force;
  }

  /** Avance case par case, d'un seul mouvement : la cadence s'installe, puis se pose. */
  async walk(pid: string, path: number[], tween: TweenFn, o: WalkOptions): Promise<void> {
    const p = this.pawns.get(pid);
    if (!p || !path.length) return;
    p.moving = true;
    const m = p.mesh;
    const stops: Stand[] = [{ at: m.position.clone(), scale: p.shown }, ...path.map((pos) => this.stand(pid, pos))];
    if (gentle()) {
      await tween(420, (q) => m.position.lerpVectors(stops[0]!.at, stops.at(-1)!.at, ease.inOutSine(q)));
      o.landed(path.at(-1)!, true);
      return this.arrive(p, path.at(-1)!);
    }
    // Le premier et le dernier bond prennent un peu plus de temps que les autres.
    const n = path.length;
    const weight = (k: number) => (k === 0 || k === n - 1 ? 1.22 : 1);
    const ends: number[] = [];
    for (let k = 0, t = 0; k < n; k++) ends.push((t += weight(k)));
    const total = ends[n - 1]!;
    let at = -1;
    o.follow(stops[1]!.at, true);
    await tween(o.hop * total, (q) => {
      const t = q * total;
      let k = Math.max(0, at);
      while (k < n - 1 && t >= ends[k]!) k++;
      if (k !== at) {
        // Plusieurs cases ont pu passer dans une image lente : chacune réagit.
        for (let j = Math.max(0, at); j < k; j++) this.touch(p, path[j]!, false, o);
        at = k;
        p.spring -= 2.6;
      }
      const a = stops[k]!;
      const b = stops[k + 1]!;
      const from = k ? ends[k - 1]! : 0;
      const u = span((t - from) / (ends[k]! - from), CROUCH, 1);
      const dx = b.at.x - a.at.x;
      const dz = b.at.z - a.at.z;
      const far = Math.hypot(dx, dz);
      m.position.set(a.at.x + dx * u, lerp(a.at.y, b.at.y, u) + 4 * u * (1 - u) * (0.22 + far * 0.13), a.at.z + dz * u);
      p.ground = lerp(a.at.y, b.at.y, u);
      p.size = lerp(a.scale, b.scale, u);
      // Il se penche en partant, se redresse en arrivant.
      const lean = Math.sin(clamp01(u * 1.05) * Math.PI) * (0.5 - u) * 0.42;
      m.rotation.set((dz / (far || 1)) * lean, 0, (-dx / (far || 1)) * lean);
      o.follow(this.v.set(lerp(a.at.x, b.at.x, u) + dx * 0.6, 0, lerp(a.at.z, b.at.z, u) + dz * 0.6), false);
      if (q === 1) this.touch(p, path[n - 1]!, true, o);
    });
    m.rotation.set(0, 0, 0);
    this.arrive(p, path[n - 1]!);
  }

  private touch(p: Pawn, pos: number, last: boolean, o: WalkOptions): void {
    p.spring = last ? -5.2 : -3.4;
    o.landed(pos, last);
    sfx.step();
  }

  /** Trajet direct, en l'air, avec une pirouette. */
  async fly(pid: string, to: number, tween: TweenFn, o: { ms: number; height: number; follow: WalkOptions["follow"]; landed: WalkOptions["landed"] }): Promise<void> {
    const p = this.pawns.get(pid);
    if (!p) return;
    p.moving = true;
    const m = p.mesh;
    const a = m.position.clone();
    const from = p.size;
    const { at: b, scale } = this.stand(pid, to);
    if (gentle()) await tween(420, (k) => m.position.lerpVectors(a, b, ease.inOutSine(k)));
    else {
      p.spring -= 4.4;
      o.follow(a, true);
      let gone = false;
      await tween(o.ms, (k) => {
        const u = span(k, 0.13, 1);
        if (u > 0 && !gone) {
          gone = true;
          p.spring += 5;
          o.follow(b, true);
        }
        // Presque droit au but dans le plan ; l'arc, lui, ralentit en haut.
        const e = lerp(u, ease.inOutSine(u), 0.6);
        m.position.lerpVectors(a, b, e);
        m.position.y += 4 * u * (1 - u) * o.height;
        p.ground = lerp(a.y, b.y, e);
        p.size = lerp(from, scale, u);
        m.rotation.y = ease.inOut(u) * Math.PI * 2;
        m.rotation.z = Math.sin(u * Math.PI * 2) * 0.16 * Math.sign(a.x - b.x || 1);
      });
      p.spring = -7;
    }
    m.rotation.set(0, 0, 0);
    o.landed(to, true);
    sfx.step();
    this.arrive(p, to);
  }

  /** Faillite : le pion vacille, tombe sur le flanc, puis s'en va. */
  async topple(pid: string, tween: TweenFn): Promise<void> {
    const p = this.pawns.get(pid);
    if (!p || !p.mesh.visible) return;
    p.moving = true;
    const m = p.mesh;
    const { x, y, z } = m.position;
    const s = p.size;
    const side = x > 0 ? 1 : -1;
    await tween(gentle() ? 300 : 1500, (k) => {
      const sway = Math.sin(span(k, 0, 0.3) * Math.PI * 2) * 0.12;
      const fall = ease.drop(span(k, 0.28, 0.72));
      m.rotation.z = side * (sway + fall * 1.48);
      m.position.set(x - side * fall * 0.1, y + fall * 0.13 * s, z);
      p.size = s * Math.max(0.001, 1 - ease.inOut(span(k, 0.8, 1)));
    });
    m.visible = false;
    m.rotation.set(0, 0, 0);
    p.moving = false;
  }

  /** Victoire : trois sauts sur place, le dernier plus haut, en tournant. */
  async cheer(pid: string, tween: TweenFn): Promise<void> {
    const p = this.pawns.get(pid);
    if (!p || gentle()) return;
    p.moving = true;
    const m = p.mesh;
    const base = p.goal.clone();
    let at = -1;
    await tween(2100, (k) => {
      const t = k * 3;
      const j = Math.min(2, Math.floor(t));
      if (j !== at) p.spring -= (at = j) === 2 ? 5 : 3.6;
      const u = span(t - j, 0.2, 1);
      m.position.copy(base);
      m.position.y += 4 * u * (1 - u) * (j === 2 ? 0.95 : 0.42);
      m.rotation.y = j === 2 ? ease.inOutSine(u) * Math.PI * 2 : 0;
    });
    m.rotation.set(0, 0, 0);
    p.spring = -6;
    p.moving = false;
  }

  private arrive(p: Pawn, pos: number): void {
    p.pos = pos;
    p.moving = false;
    this.restack();
  }

  /** Le cercle du tour, qui respire avec le décor. */
  get breath(): THREE.Object3D {
    return this.halo;
  }

  /** Ressorts, rangement, ombres et cercle du tour. Rend vrai tant que quelque chose bouge. */
  update(dt: number, clock: number, life: number): boolean {
    let busy = false;
    for (let k = 0; k < this.order.length; k++) {
      const p = this.order[k]!;
      const m = p.mesh;
      if (!m.visible) {
        this.contacts.hide(k);
        continue;
      }
      if (!p.moving && m.position.distanceToSquared(p.goal) > 1e-6) {
        m.position.lerp(p.goal, 1 - Math.exp(-dt * 8));
        busy = true;
      }
      if (Math.abs(p.squash) + Math.abs(p.spring) > 0.002) {
        // Solution exacte du ressort amorti : la même à toutes les cadences.
        const w = STIFF * Math.sqrt(1 - DAMP * DAMP);
        const f = Math.exp(-STIFF * DAMP * dt);
        const c = Math.cos(w * dt);
        const s = Math.sin(w * dt);
        const b = (p.spring + STIFF * DAMP * p.squash) / w;
        const x = f * (p.squash * c + b * s);
        p.spring = f * (p.spring * c - ((STIFF * DAMP * p.spring + STIFF * STIFF * p.squash) / w) * s);
        p.squash = x;
        busy = true;
      } else p.squash = p.spring = 0;
      if (p.moving || Math.abs(p.shown - p.size) < 0.002) p.shown = p.size;
      else {
        p.shown += (p.size - p.shown) * (1 - Math.exp(-dt * 8));
        busy = true;
      }
      const q = Math.max(-0.3, Math.min(0.22, p.squash));
      const size = p.shown;
      m.scale.set(size * (1 - q * 0.5), size * (1 + q), size * (1 - q * 0.5));
      this.contacts.put(k, m.position.x, p.ground, m.position.z, 0.36 * size, m.position.y - p.ground);
    }
    return this.ring(dt, clock, life) || busy;
  }

  private ring(dt: number, clock: number, life: number): boolean {
    const leaving = this.ringed !== this.wanted;
    const goal = leaving ? 0 : this.ringed ? 1 : 0;
    const still = Math.abs(goal - this.open) < 0.004;
    this.open = still ? goal : this.open + (goal - this.open) * (1 - Math.exp(-dt * (leaving ? 16 : 7)));
    if (leaving && this.open < 0.05) {
      this.ringed = this.wanted;
      this.open = 0;
    }
    const p = this.ringed;
    const { halo } = this;
    halo.visible = !!p && p.mesh.visible && this.open > 0;
    if (halo.visible && p) {
      if (!leaving) halo.material.color.copy(this.tint);
      halo.position.set(p.mesh.position.x, p.ground + 0.012, p.mesh.position.z);
      // Il s'ouvre un peu trop grand, puis se resserre ; ensuite il respire avec le décor.
      halo.scale.setScalar(p.size * (1.04 + (1 - this.open) * (leaving ? -0.4 : 0.9) + Math.sin(clock / 420) * 0.05 * life));
      halo.material.opacity = 0.92 * this.open;
    }
    return !still || leaving;
  }
}

const WHITE = new THREE.Color(0xffffff);
