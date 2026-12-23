import * as THREE from "three";
import { MAX_ACTORS, Prize, St, type MapDef, type Scene, type Space } from "@tripot/shared/theheist";
import { assemble, box } from "../common/three/shapes.js";
import { Batch, model, part, pose } from "./objects.js";

/*
 * Ce qui se vole, s'actionne ou s'ouvre : la cible, les interrupteurs, le tableau électrique, les deux sorties. Des
 * boîtes simples de la même taille tant que les modèles de l'atelier n'arrivent pas.
 */

/** La cible de chaque lieu : `cible_<nom>` à porter, `socle_<nom>` pour sa vitrine. */
export const PRIZE = { rue: "collier", casino: "jetons", metro: "mallette" } as const;
/** Fichiers à charger d'avance. */
export const gearModels = (): string[] => ["interrupteur", "tableau", ...Object.entries(PRIZE).flatMap(([map, n]) => [`cible_${n}`, `socle_${n}`, `sortie_${map}`])];

const m = new THREE.Matrix4();
const flat = (g: THREE.BufferGeometry): THREE.BufferGeometry => (g.index ? g.toNonIndexed() : g);
const plain = (w: number, h: number, d: number, color: number, y: number, glow = 0): THREE.BufferGeometry => assemble([flat(part(box(w, h, d, 0.01), color, [0, y, d / 2], glow))]);

/** Un point flou, du centre vers le bord. */
function glowDot(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, a] of [[0, 1], [0.25, 0.55], [0.6, 0.14], [1, 0]] as const) r.addColorStop(at, `rgba(255,255,255,${a})`);
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class Gear {
  readonly group = new THREE.Group();
  private readonly prize: Batch;
  /** Étoiles au-dessus d'un joueur sonné ou assommé ; fusée éclairante posée au sol. */
  private readonly stars: Batch;
  private readonly flares: Batch;
  /** Deux états, deux maillages : allumé et éteint, courant et coupure, fermée et ouverte. */
  private readonly switches: readonly [Batch, Batch];
  private readonly breaker: readonly [Batch, Batch];
  private readonly doors: readonly [Batch, Batch];
  private readonly places: THREE.Matrix4[];
  private readonly thresholds: THREE.Matrix4[];
  /** Interrupteurs allumés (un bit chacun), courant coupé, sortie ouverte : rien à refaire tant que rien ne change. */
  private shown = -1;
  /** La cible luit doucement tant qu'elle est à prendre : une lueur dans le lieu, cachée par ce qui la cache. */
  private readonly halo: readonly [THREE.Sprite, THREE.Sprite];
  private gone = false;

  constructor(private readonly def: MapDef, space: Space, material: THREE.Material) {
    const add = (g: THREE.BufferGeometry, n: number): Batch => {
      const b = new Batch(g, material, n);
      this.group.add(b.mesh);
      return b;
    };
    this.prize = add(plain(0.46, 0.34, 0.14, 0xc99334, 0.17, 0.2), 1);
    this.stars = add(plain(0.5, 0.05, 0.5, 0xffd23f, 0, 1), MAX_ACTORS);
    this.flares = add(plain(0.06, 0.06, 0.2, 0xd8452e, 0, 0.6), 8);
    const soft = new THREE.SpriteMaterial({ map: glowDot(), color: 0xffd48a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    this.halo = [new THREE.Sprite(soft), new THREE.Sprite(soft)];
    this.group.add(...this.halo);
    const n = def.switches.length;
    this.switches = [add(plain(0.19, 0.27, 0.05, 0xe8e2d4, 0), n), add(plain(0.19, 0.27, 0.05, 0xb98a5a, 0, 0.3), n)];
    this.breaker = [add(plain(0.6, 0.9, 0.15, 0x5f706a, 1.45), 1), add(plain(0.6, 0.9, 0.15, 0x8a4a3a, 1.45, 0.2), 1)];
    this.doors = [add(plain(1.9, 2.1, 0.2, 0x3b3f45, 1.05), 2), add(plain(1.9, 2.1, 0.2, 0x2f7a4a, 1.05, 0.4), 2)];
    this.places = def.switches.map((s) => pose(new THREE.Matrix4(), s.x, s.y, s.z + 1.35, s.dir));
    // La porte se pose au dos de sa sortie, contre le mur le plus proche.
    this.thresholds = def.exits.map((e) => {
      const [c, q] = [Math.cos(e.dir), Math.sin(e.dir)];
      const wall = Math.min(4, space.ray(e.x, e.y, e.z + 1, e.x - c * 4, e.y - q * 4, e.z + 1, false));
      return pose(new THREE.Matrix4(), e.x - c * (wall - 0.01), e.y - q * (wall - 0.01), e.z, e.dir);
    });
    const id = PRIZE[def.id];
    const dress = async (file: string, into: readonly (readonly [Batch, string])[]): Promise<void> => {
      const parts = await model(file);
      for (const [b, node] of into) {
        const geo = parts?.get(node);
        if (!geo) continue;
        if (this.gone) geo.dispose();
        else b.mesh.geometry.dispose(), (b.mesh.geometry = geo);
      }
    };
    void dress(`cible_${id}`, [[this.prize, `cible_${id}`]]);
    void dress("equipement", [[this.stars, "etoiles"], [this.flares, "fusee"]]);
    void dress("interrupteur", [[this.switches[0], "allume"], [this.switches[1], "eteint"]]);
    void dress("tableau", [[this.breaker[0], "allume"], [this.breaker[1], "coupe"]]);
    void dress(`sortie_${def.id}`, [[this.doors[0], "ferme"], [this.doors[1], "ouvert"]]);
  }

  frame(s: Scene, hide: number, time: number, blur: Uint8Array): void {
    this.prize.n = 0;
    const { prize } = s;
    if (prize.st === Prize.Ground) this.prize.add(pose(m, prize.x, prize.y, prize.z + 0.06 + Math.sin(time * 3) * 0.03, time * 1.4));
    else if (prize.st === Prize.Carried) {
      const p = s.actors[prize.by];
      // Accrochée dans le dos, la face vers l'extérieur.
      if (p?.seen && p.slot !== hide && !blur[p.slot]) this.prize.add(pose(m, p.x - Math.cos(p.face) * 0.25, p.y - Math.sin(p.face) * 0.25, p.z + (p.duck ? 0.55 : 0.93), p.face + Math.PI));
    }
    this.prize.end();
    const t = this.def.target;
    this.halo.forEach((h, i) => {
      h.visible = prize.st !== Prize.Carried && (prize.st === Prize.Home || i === 0);
      // Dans sa vitrine, une lueur par face ; au sol, une seule.
      const side = prize.st === Prize.Home ? (i ? -0.36 : 0.36) : 0;
      h.position.set(prize.x + Math.cos(t.dir) * side, prize.z + (prize.st === Prize.Home ? 0.98 : 0.3), -(prize.y + Math.sin(t.dir) * side));
      h.scale.setScalar(1.15 + 0.08 * Math.sin(time * 2.2));
      h.material.opacity = 0.42 + 0.1 * Math.sin(time * 2.2);
    });
    this.stars.n = this.flares.n = 0;
    // Couché, la tête est près du sol. Un joueur qu'on ne voit pas n'a pas d'étoiles.
    for (const p of s.actors) if (p.vis > 0.6 && p.slot !== hide && (p.st === St.Down || p.st === St.Stun)) this.stars.add(pose(m, p.x, p.y, p.z + (p.st === St.Down ? 0.62 : 1.98), time * 2.6 + p.slot));
    for (const g of s.glows) if (g.kind === 1) this.flares.add(pose(m, g.x, g.y, g.z - 0.64, g.x * 5));
    this.stars.end();
    this.flares.end();
    // Le reste ne change qu'avec une lampe ou une porte.
    const { switches, lamps, breaker } = this.def;
    let on = 0;
    for (let i = 0; i < switches.length; i++) for (let n = 0; n < lamps.length; n++) if (lamps[n]!.zone === switches[i]!.zone && lamps[n]!.mains && s.light.lamps[n]) on |= 1 << i;
    const key = on * 16 + (s.wide ? 8 : 0) + (s.exit + 1) * 2 + (s.cut ? 1 : 0);
    if (key === this.shown) return;
    this.shown = key;
    for (const b of [...this.switches, ...this.breaker, ...this.doors]) b.n = 0;
    this.places.forEach((at, i) => this.switches[on & (1 << i) ? 0 : 1].add(at));
    this.breaker[s.cut ? 1 : 0].add(pose(m, breaker.x, breaker.y, breaker.z, breaker.dir));
    this.thresholds.forEach((at, i) => this.doors[s.exit >= 0 && (s.wide || i === s.exit) ? 1 : 0].add(at));
    for (const b of [...this.switches, ...this.breaker, ...this.doors]) b.end();
  }

  dispose(): void {
    this.gone = true;
    this.halo[0].material.map?.dispose();
    this.halo[0].material.dispose();
    for (const b of [this.prize, this.stars, this.flares, ...this.switches, ...this.breaker, ...this.doors]) b.mesh.geometry.dispose(), b.mesh.dispose();
  }
}
