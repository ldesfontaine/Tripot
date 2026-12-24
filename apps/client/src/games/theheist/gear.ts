import * as THREE from "three";
import { EXITS, LEDS, Look, MAX_ACTORS, MAX_PRIZES, Prize, St, type MapDef, type Scene, type Space } from "@tripot/shared/theheist";
import { assemble } from "../common/three/shapes.js";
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
const v = new THREE.Vector3();
const flat = (g: THREE.BufferGeometry): THREE.BufferGeometry => (g.index ? g.toNonIndexed() : g);
/** Arêtes vives, douze triangles : un arrondi de quelques millimètres en coûte trois cents, et ne se voit pas. */
const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
const plain = (w: number, h: number, d: number, color: number, y: number, glow = 0): THREE.BufferGeometry => assemble([flat(part(box(w, h, d), color, [0, y, d / 2], glow))]);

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
  /** Toutes les vitrines de la réserve, pleines ou vides : deux maillages pour tout le lieu. */
  private readonly cases: readonly [Batch, Batch];
  /** Le meuble de ces vitrines, quand il est à part (au casino) : celui de la salle peinte le remplace. */
  private readonly stands: Batch | null;
  /** Une housse, tant que mon camp ne sait pas ce qu'il y a dessous. */
  private readonly covers: Batch;
  private filled = "";
  /** Les voyants des serrures, éteints et allumés : trois par face de vitrine et par sortie. */
  private readonly leds: readonly [Batch, Batch];
  private ledKey = "";
  /** Étoiles au-dessus d'un joueur sonné ou assommé ; fusée éclairante posée au sol. */
  private readonly stars: Batch;
  private readonly flares: Batch;
  /** Deux états, deux maillages : allumé et éteint, courant et coupure, fermée et ouverte. */
  private readonly switches: readonly [Batch, Batch];
  private readonly breaker: readonly [Batch, Batch];
  private readonly doors: readonly [Batch, Batch];
  private readonly places: THREE.Matrix4[];
  private readonly thresholds: { at: THREE.Matrix4; wall: boolean }[];
  private readonly ropes: Batch;
  /** Interrupteurs allumés (un bit chacun), courant coupé, sortie ouverte : rien à refaire tant que rien ne change. */
  private shown = -1;
  /** La cible luit doucement tant qu'elle est à prendre : une lueur dans le lieu, cachée par ce qui la cache. */
  private readonly halo: THREE.Sprite[];
  private gone = false;

  constructor(private readonly def: MapDef, space: Space, material: THREE.Material) {
    const add = (g: THREE.BufferGeometry, n: number): Batch => {
      const b = new Batch(g, material, n);
      this.group.add(b.mesh);
      return b;
    };
    this.prize = add(plain(0.46, 0.34, 0.14, 0xc99334, 0.17, 0.2), MAX_PRIZES);
    this.cases = [add(plain(1.2, 1.1, 0.6, 0x5a3b2a, 0.55, 0.1), def.pool.length), add(plain(1.2, 1.1, 0.6, 0x46301f, 0.55), def.pool.length)];
    // Le modèle est centré sur sa place : la boîte d'attente aussi.
    for (const b of this.cases) b.mesh.geometry.translate(0, 0, -0.3);
    this.stands = def.id === "casino" ? add(plain(1.2, 1.1, 0.6, 0x46301f, 0.55), def.pool.length) : null;
    this.stands?.mesh.geometry.translate(0, 0, -0.3);
    if (this.stands) for (const l of def.pool) this.stands.add(pose(m, l.x, l.y, l.z, l.dir));
    this.stands?.end();
    this.covers = add(plain(1.24, 0.42, 0.64, 0x6b2430, 0.93), MAX_PRIZES);
    this.covers.mesh.geometry.translate(0, 0, -0.32);
    const many = (MAX_PRIZES * 2 + EXITS) * LEDS;
    this.leds = [add(plain(0.055, 0.055, 0.02, 0x3a1614, 0), many), add(plain(0.07, 0.07, 0.025, 0xffe2a8, 0, 1), many)];
    this.stars = add(plain(0.5, 0.05, 0.5, 0xffd23f, 0, 1), MAX_ACTORS);
    this.flares = add(plain(0.06, 0.06, 0.2, 0xd8452e, 0, 0.6), 8);
    const soft = new THREE.SpriteMaterial({ map: glowDot(), color: 0xffd48a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    // Une par objet, plus une pour l'autre face d'une vitrine qui en a deux.
    this.halo = Array.from({ length: MAX_PRIZES + 1 }, () => new THREE.Sprite(soft));
    this.group.add(...this.halo);
    const n = def.switches.length;
    this.switches = [add(plain(0.19, 0.27, 0.05, 0xe8e2d4, 0), n), add(plain(0.19, 0.27, 0.05, 0xb98a5a, 0, 0.3), n)];
    this.breaker = [add(plain(0.6, 0.9, 0.15, 0x5f706a, 1.45), 1), add(plain(0.6, 0.9, 0.15, 0x8a4a3a, 1.45, 0.2), 1)];
    this.doors = [add(plain(1.9, 2.1, 0.2, 0x3b3f45, 1.05), EXITS), add(plain(1.9, 2.1, 0.2, 0x2f7a4a, 1.05, 0.4), EXITS)];
    // Sans mur derrière elle, une sortie est une échelle qui pend du toit.
    const rung = (y: number): THREE.BufferGeometry => flat(part(box(0.46, 0.05, 0.05), 0xb68b40, [0, y, 0]));
    this.ropes = add(assemble([...[-0.25, 0.25].map((x) => flat(part(box(0.04, 3.4, 0.04), 0x8f8474, [x, 1.7, 0]))), ...Array.from({ length: 9 }, (_, i) => rung(0.3 + i * 0.36))]), EXITS);
    this.places = def.switches.map((s) => pose(new THREE.Matrix4(), s.x, s.y, s.z + 1.35, s.dir));
    // La porte se pose au dos de sa sortie, contre le mur le plus proche.
    this.thresholds = def.exits.map((e) => {
      const [c, q] = [Math.cos(e.dir), Math.sin(e.dir)];
      const back = space.ray(e.x, e.y, e.z + 1, e.x - c * 4, e.y - q * 4, e.z + 1, false);
      const wall = back < 2.2;
      const d = wall ? back - 0.01 : 0.5;
      return { at: pose(new THREE.Matrix4(), e.x - c * d, e.y - q * d, e.z, e.dir), wall };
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
    void dress(`socle_${id}`, [[this.cases[0], "plein"], [this.cases[1], "vide"], ...(this.stands ? [[this.stands, "meuble"] as const] : [])]);
    void dress("equipement", [[this.stars, "etoiles"], [this.flares, "fusee"]]);
    void dress("interrupteur", [[this.switches[0], "allume"], [this.switches[1], "eteint"]]);
    void dress("tableau", [[this.breaker[0], "allume"], [this.breaker[1], "coupe"]]);
    void dress(`sortie_${def.id}`, [[this.doors[0], "ferme"], [this.doors[1], "ouvert"]]);
  }

  /** La salle peinte est là, avec ses propres meubles. */
  roomReady(): void {
    if (this.stands) this.stands.mesh.visible = false;
  }

  frame(s: Scene, hide: number, time: number, blur: Uint8Array): void {
    this.prize.n = 0;
    let [full, hid] = [0, 0];
    let halos = 0;
    const glow = (p: { x: number; y: number }, dir: number, side: number, z: number): void => {
      const h = this.halo[halos++];
      if (h) h.position.set(p.x + Math.cos(dir) * side, z, -(p.y + Math.sin(dir) * side));
    };
    for (const p of s.prizes) {
      if (p.st === Prize.Home) {
        const l = this.def.pool[p.at]!;
        if (p.look === Look.Bare) continue;
        if (p.look === Look.Full) full |= 1 << p.at;
        else hid |= 1 << p.at;
        // Une lueur par face ouverte.
        glow(l, l.dir, 0.36, l.z + 0.98);
        if (l.two) glow(l, l.dir, -0.36, l.z + 0.98);
      } else if (p.st === Prize.Ground) {
        this.prize.add(pose(m, p.x, p.y, p.z + 0.06 + Math.sin(time * 3) * 0.03, time * 1.4));
        glow(p, 0, 0, p.z + 0.3);
      } else if (p.st === Prize.Carried) {
        const o = s.actors[p.by];
        // Accrochée dans le dos, la face vers l'extérieur.
        if (o?.seen && o.slot !== hide && !blur[o.slot]) this.prize.add(pose(m, o.x - Math.cos(o.face) * 0.25, o.y - Math.sin(o.face) * 0.25, o.z + (o.duck ? 0.55 : 0.93), o.face + Math.PI));
      }
    }
    this.prize.end();
    this.halo.forEach((h, i) => {
      h.visible = i < halos;
      h.scale.setScalar(1.15 + 0.08 * Math.sin(time * 2.2));
    });
    this.halo[0]!.material.opacity = 0.42 + 0.1 * Math.sin(time * 2.2);
    const cases = `${full},${hid}`;
    if (cases !== this.filled) {
      this.filled = cases;
      this.cases[0].n = this.cases[1].n = this.covers.n = 0;
      this.def.pool.forEach((l, i) => hid & (1 << i) && this.covers.add(pose(m, l.x, l.y, l.z, l.dir)));
      this.covers.end();
      this.def.pool.forEach((l, i) => this.cases[full & (1 << i) ? 0 : 1].add(pose(m, l.x, l.y, l.z, l.dir)));
      for (const b of this.cases) b.end();
    }
    this.lights(s);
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
    const key = on * 32 + (s.exit + 1) * 4 + (s.cut ? 1 : 0);
    if (key === this.shown) return;
    this.shown = key;
    for (const b of [...this.switches, ...this.breaker, ...this.doors, this.ropes]) b.n = 0;
    this.places.forEach((at, i) => this.switches[on & (1 << i) ? 0 : 1].add(at));
    this.breaker[s.cut ? 1 : 0].add(pose(m, breaker.x, breaker.y, breaker.z, breaker.dir));
    this.thresholds.forEach(({ at, wall }, i) => (wall ? this.doors[i === s.exit ? 1 : 0] : this.ropes).add(at));
    for (const b of [...this.switches, ...this.breaker, ...this.doors, this.ropes]) b.end();
  }

  /** Trois voyants par serrure : sur le bord de chaque face d'une vitrine, au-dessus d'une sortie. Rien à refaire tant qu'aucun ne change. */
  private lights(s: Scene): void {
    const cases = s.prizes.filter((p) => p.st === Prize.Home);
    const key = `${cases.map((p) => `${p.at}:${p.leds}`)}|${s.fled}|${s.exit}|${s.leds}`;
    if (key === this.ledKey) return;
    this.ledKey = key;
    for (const b of this.leds) b.n = 0;
    const row = (x: number, y: number, z: number, dir: number, lit: number, gap: number): void => {
      for (let k = 0; k < LEDS; k++) this.leds[k < lit ? 1 : 0].add(pose(m, x - Math.sin(dir) * (k - 1) * gap, y + Math.cos(dir) * (k - 1) * gap, z, dir));
    };
    for (const p of cases) {
      const l = this.def.pool[p.at]!;
      for (const k of l.two ? [1, -1] : [1]) row(l.x + Math.cos(l.dir) * 0.31 * k, l.y + Math.sin(l.dir) * 0.31 * k, l.z + 0.62, k > 0 ? l.dir : l.dir + Math.PI, p.leds, 0.13);
    }
    this.def.exits.forEach((e, i) => {
      v.setFromMatrixPosition(this.thresholds[i]!.at);
      row(v.x + Math.cos(e.dir) * 0.24, -v.z + Math.sin(e.dir) * 0.24, e.z + 1.66, e.dir, i === s.exit ? LEDS : (s.leds[i] ?? 0), 0.26);
    });
    for (const b of this.leds) b.end();
  }


  dispose(): void {
    this.gone = true;
    this.halo[0]!.material.map?.dispose();
    this.halo[0]!.material.dispose();
    for (const b of [this.prize, ...this.cases, ...(this.stands ? [this.stands] : []), this.stars, this.flares, ...this.switches, ...this.breaker, ...this.doors, ...this.leds, this.covers, this.ropes]) b.mesh.geometry.dispose(), b.mesh.dispose();
  }
}
