import * as THREE from "three";
import { sfx } from "../../../sound.js";
import type { TweenFn } from "./dice-cup.js";
import { ease } from "./ease.js";

export interface Pawn {
  mesh: THREE.Mesh;
  pos: number;
  moving: boolean;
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

/** Les pions d'un plateau : création, rangement sur les cases, bonds et vols, cercle du tour. */
export class PawnTrack {
  private readonly pawns = new Map<string, Pawn>();
  private readonly material = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide });
  private readonly halo: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private turnOf: string | null = null;

  constructor(
    private readonly parent: THREE.Object3D,
    private readonly model: (kind: number, color: number) => THREE.BufferGeometry,
    /** Place du k-ième pion sur n, sur une case. */
    private readonly place: (pos: number, k: number, n: number) => Stand,
  ) {
    this.halo = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.245, 56), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.9 }));
    this.halo.rotation.x = -Math.PI / 2;
    this.halo.visible = false;
    parent.add(this.halo);
  }

  sync(players: readonly TrackPlayer[], out: (p: TrackPlayer) => boolean): void {
    players.forEach((p, k) => {
      let pawn = this.pawns.get(p.id);
      if (!pawn) {
        const mesh = new THREE.Mesh(this.model(k, p.color), this.material);
        mesh.castShadow = true;
        this.parent.add(mesh);
        pawn = { mesh, pos: p.pos, moving: false };
        this.pawns.set(p.id, pawn);
      }
      pawn.mesh.visible = !out(p);
      pawn.pos = p.pos;
    });
    this.restack();
  }

  get(pid: string): Pawn | undefined {
    return this.pawns.get(pid);
  }

  setTurn(pid: string | null, color = 0xffffff): void {
    this.turnOf = pid;
    this.halo.material.color.set(color).lerp(new THREE.Color(0xffffff), 0.35);
  }

  private stand(pid: string, pos: number): Stand {
    const here = [...this.pawns].filter(([id, p]) => id === pid || (p.pos === pos && !p.moving && p.mesh.visible)).map(([id]) => id);
    return this.place(pos, Math.max(0, here.indexOf(pid)), here.length);
  }

  restack(): void {
    for (const [id, p] of this.pawns) {
      if (p.moving) continue;
      const s = this.stand(id, p.pos);
      p.mesh.position.copy(s.at);
      p.mesh.scale.setScalar(s.scale);
    }
  }

  /** Avance case par case ; `follow` place la caméra, `landed` fait vivre la case touchée. */
  async walk(pid: string, path: number[], tween: TweenFn, o: { hop: number; follow: (at: THREE.Vector3) => void; landed: (pos: number) => void }): Promise<void> {
    const p = this.pawns.get(pid);
    if (!p || !path.length) return;
    p.moving = true;
    const m = p.mesh;
    for (const next of path) {
      const a = m.position.clone();
      const { at: b, scale } = this.stand(pid, next);
      o.follow(b);
      await tween(o.hop, (q) => {
        m.position.lerpVectors(a, b, ease.inOutSine(q));
        const air = Math.sin(q * Math.PI);
        m.position.y += air * 0.36;
        m.scale.set(scale * (1 - air * 0.05), scale * (1 + air * 0.09), scale * (1 - air * 0.05));
        m.rotation.z = Math.sin(q * Math.PI * 2) * -0.07 * Math.sign(b.x - a.x || 1);
      });
      o.landed(next);
      sfx.step();
    }
    m.rotation.z = 0;
    this.arrive(p, path.at(-1)!);
  }

  /** Trajet direct, en l'air, avec une pirouette. */
  async fly(pid: string, to: number, tween: TweenFn, o: { ms: number; height: number; follow: (at: THREE.Vector3) => void }): Promise<void> {
    const p = this.pawns.get(pid);
    if (!p) return;
    p.moving = true;
    const m = p.mesh;
    const a = m.position.clone();
    const from = m.scale.x;
    const { at: b, scale } = this.stand(pid, to);
    o.follow(b);
    await tween(o.ms, (k) => {
      const e = ease.inOut(k);
      m.position.lerpVectors(a, b, e);
      m.position.y += Math.sin(k * Math.PI) * o.height;
      m.rotation.y = e * Math.PI * 2;
      m.scale.setScalar(from + (scale - from) * k);
    });
    m.rotation.y = 0;
    this.arrive(p, to);
  }

  private arrive(p: Pawn, pos: number): void {
    p.pos = pos;
    p.moving = false;
    this.restack();
  }

  /** Le cercle du tour respire sous le pion. */
  update(now: number): void {
    const p = this.turnOf ? this.pawns.get(this.turnOf) : undefined;
    this.halo.visible = !!p && !p.moving && p.mesh.visible;
    if (!p) return;
    this.halo.position.copy(p.mesh.position);
    this.halo.position.y += 0.012;
    this.halo.scale.setScalar(p.mesh.scale.x * (1.04 + Math.sin(now / 420) * 0.05));
  }
}
