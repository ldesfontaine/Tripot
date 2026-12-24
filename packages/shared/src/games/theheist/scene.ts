import { St, Team, eyeOf, fromTurn, heightOf, type Body, type Input } from "./body.js";
import { CLASSES, FLARE } from "./classes.js";
import type { Flash, Torch } from "./light.js";
import { fieldOf, type MapDef } from "./maps.js";
import { clearOf, reveal, type Known } from "./reveal.js";
import { readExits } from "./exits.js";
import { MAX_ACTORS, MAX_PRIZES, Prize, SPARK, reachOf } from "./sim.js";
import { gleams } from "./rythme.js";
import type { Space, Thing } from "./space.js";
import { ANG, AT_ACTORS, AT_GLOWS, AT_LAMPS, AT_LOCKS, AT_PRIZES, AT_THINGS, AT_TORCHES, Flag, LOW, MAX_GLOWS, MAX_TORCHES, PRIZE_W, SLOTS, lookOf, norm } from "./table.js";
import type { Row, Rows } from "../../net/rows.js";
import type { Vec } from "../../net/rules.js";

/** Des tables reçues à l'image à dessiner. */

export interface ActorPose {
  slot: number;
  team: number;
  /** Présent à l'écran, `vis` de 0 à 1 : une silhouette jusqu'à la moitié, puis ses couleurs (reveal.ts). */
  seen: boolean;
  vis: number;
  away: boolean;
  gone: boolean;
  local: boolean;
  x: number;
  y: number;
  z: number;
  face: number;
  pitch: number;
  st: number;
  k: number;
  pdir: number;
  duck: boolean;
  air: boolean;
  safe: boolean;
  /** Porte un objet, et lequel (-1 : les mains libres). */
  bag: boolean;
  held: number;
  speed: number;
  /** Tâche en cours, -1 sinon. */
  loot: number;
  cls: number;
  lamp: boolean;
}

export interface ThingPose extends Thing {
  slot: number;
}
/** Éclair ou fusée, prêt à dessiner. */
export interface GlowPose extends Flash {
  kind: number;
  /** Temps restant, en dixièmes de seconde. */
  left: number;
}

/** `at` : sa vitrine ; `by` : place du porteur, -1 si inconnu ; `back` : un vigile l'a touché, il repart. */
export interface PrizePose {
  at: number;
  st: number;
  x: number;
  y: number;
  z: number;
  by: number;
  back: boolean;
  /** Ce que mon camp sait de la vitrine : `Look`. */
  look: number;
  /** Voyants allumés de sa serrure, tels que je les ai vus. */
  leds: number;
}

export interface Scene {
  tick: number;
  phase: number;
  phaseEnd: number;
  round: number;
  rounds: number;
  map: MapDef;
  /** Sortie ouverte, -1 si aucune. */
  exit: number;
  /** Secondes avant que les sorties se forcent, 0 ensuite. */
  shut: number;
  /** L'autre sortie est ouverte aussi. */
  /** Un objet a été volé cette manche. */
  fled: boolean;
  /** Voyants de chaque sortie, tels que je les ai vus. */
  leds: number[];
  lives: number;
  livesMax: number;
  cut: boolean;
  /** Peut-on couper le courant ? */
  cuttable: boolean;
  /** Les objets de la manche. */
  prizes: PrizePose[];
  eventOn: number;
  eventEnd: number;
  humans: number;
  actors: ActorPose[];
  things: ThingPose[];
  glows: GlowPose[];
  /** L'éclairage du moment, celui des règles : lampes, torches, éclairs. */
  light: { lamps: Uint8Array; torches: Torch[]; flashes: Flash[] };
  /** Lampes cassées pour la manche. */
  broken: Uint8Array;
  /** État connu de chaque porte, grille et volet. */
  gates: Uint8Array;
}
/** Ce que je suis seul à savoir de moi. */
export interface Mine {
  hp: number;
  safe: number;
  /** Ticks avant le retour. */
  back: number;
  /** Tâche en cours, de 0 à 1. */
  done: number;
  pick: [thief: number, guard: number];
  /** Lumière reçue. */
  lit: number;
}

/** Avance (ticks) avec laquelle une silhouette peut se former, au plus : au-delà, elle resterait plantée là. */
export const EARLY = 6;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const wrapped = (a: number, b: number, t: number): number => a + norm(b - a) * t;

/** Ce qu'il faut pour une image : les deux tables qui entourent l'instant, la dernière, et les places déjà lissées. */
export interface Sight {
  tick: number;
  from: Rows;
  to: Rows;
  t: number;
  latest: Rows;
  /** Tables déjà reçues, pas encore à l'heure de l'écran, de la plus proche à la plus lointaine. */
  coming: readonly { tick: number; rows: Rows }[];
  /** Mon corps prédit, là où il se dessine. */
  me: Body | null;
  space: Space;
  moved: ReadonlyMap<number, Vec & { vis: number }>;
  map: MapDef;
  gates: Uint8Array;
  team: number;
  bag: boolean;
  aim: Input;
  /** Temps depuis l'image précédente (ms). */
  dt: number;
  /** L'image sort d'un trou : qui n'est plus visible a disparu depuis longtemps, il ne s'efface pas en douceur. */
  leap: boolean;
}

export class Painter {
  /** Poses recyclées d'une image à l'autre. */
  private readonly poses: ActorPose[] = [];
  private readonly thingPoses: ThingPose[] = [];
  private readonly glowPoses: GlowPose[] = [];
  private readonly beams: Torch[] = [];
  private readonly sparks = Array.from({ length: MAX_PRIZES }, (): Flash => ({ x: 0, y: 0, z: 0, ...SPARK }));
  private readonly prizePoses: PrizePose[] = [];
  private readonly vis = new Float32Array(MAX_ACTORS);
  private readonly known: Known[] = new Array<Known>(MAX_ACTORS).fill("no");
  /** Dernière vitesse vue de chacun (m/s) : il s'efface en continuant sur sa lancée, sans rien savoir de sa vraie place. */
  private readonly drift = new Float32Array(MAX_ACTORS * 2);
  private image: Scene | null = null;

  constructor(private readonly slot: number) {}

  /** Nouvelle manche : personne n'est encore à l'écran. */
  clear(): void {
    this.vis.fill(0);
    this.known.fill("no");
  }

  /** L'image, valable jusqu'à l'appel suivant. */
  paint(sight: Sight): Scene {
    const { tick, from, to, t, latest, me, moved, map, gates, team, bag, aim, dt, leap } = sight;
    const g = latest[0]!;
    const image = (this.image ??= {
      tick: 0, phase: 0, phaseEnd: 0, round: 0, rounds: 0, map, exit: -1, shut: 0, fled: false, leds: [], lives: 0, livesMax: 0, cut: false, cuttable: true, prizes: [], eventOn: 0, eventEnd: 0, humans: 0,
      actors: [], things: [], glows: [], light: { lamps: new Uint8Array(0), torches: [], flashes: [] }, broken: new Uint8Array(0), gates,
    });
    const { actors, things, glows, light, prizes } = image;
    actors.length = things.length = glows.length = light.torches.length = light.flashes.length = 0;
    // La table suivante vaut à partir de la mi-chemin, mais pas plus d'un tick et demi trop tôt : après un trou, elle peut être loin.
    const next = sight.coming[0];
    const soon = t >= 0.5 && !!next && next.tick - tick <= 1.5;
    for (let i = 0; i < g[8]!; i++) {
      const ra = from[AT_ACTORS + i]!;
      const rb = to[AT_ACTORS + i]!;
      let r = soon ? rb : ra;
      let near = ra[0]! & Flag.Seen && rb[0]! & Flag.Seen && Math.hypot(ra[1]! - rb[1]!, ra[2]! - rb[2]!) < 2.5 * LOW;
      const pose = (this.poses[i] ??= { slot: i, x: 0, y: 0, z: 0, k: -1 } as ActorPose);
      const shown = (r[0]! & Flag.Seen) !== 0;
      pose.team = latest[AT_ACTORS + i]![0]! & Flag.Guard ? Team.Guard : Team.Thief;
      pose.away = (r[0]! & Flag.Away) !== 0;
      pose.gone = (r[0]! & Flag.Gone) !== 0;
      pose.local = false;
      const mate = i === this.slot || this.slot < 0 || pose.team === team;
      // Appris, mais pas encore à l'heure de l'écran : sa silhouette commence à se former, à la première place reçue.
      const told = shown || mate ? null : this.ahead(i, sight);
      if (told) (r = told), (near = false);
      const known: Known = (this.known[i] = shown ? "shown" : told ? "told" : "no");
      const flags = r[0]!;
      // Caché, il garde sa dernière pose le temps de s'effacer. L'apparition elle-même se règle plus bas, une fois la lumière connue.
      if (mate) this.vis[i] = shown ? 1 : 0;
      else if (leap && !shown) this.vis[i] = 0;
      pose.vis = this.vis[i]!;
      pose.seen = known !== "no" || pose.vis > 0.01;
      if (known !== "no") {
        const far = Math.hypot(r[1]! / LOW - pose.x, r[2]! / LOW - pose.y) > 3;
        if (!mate && far) this.vis[i] = pose.vis = Math.min(pose.vis, 0.15);
        const at = told ? undefined : moved.get(i);
        pose.x = at?.x ?? r[1]! / LOW;
        pose.y = at?.y ?? r[2]! / LOW;
        pose.z = at?.z ?? r[3]! / LOW;
        // Reparu loin de là où on le montrait : il revient en fondu.
        if (at && at.vis < 0.5) this.vis[i] = pose.vis = Math.min(pose.vis, at.vis);
        this.drift[i * 2] = r[13]! / 16;
        this.drift[i * 2 + 1] = r[14]! / 16;
        pose.face = near ? wrapped(ra[4]! / ANG, rb[4]! / ANG, t) : r[4]! / ANG;
        pose.st = r[5]!;
        pose.k = r[6]! - 1;
        pose.pdir = near && ra[6] === rb[6] ? wrapped(ra[7]! / ANG, rb[7]! / ANG, t) : r[7]! / ANG;
        pose.duck = (flags & Flag.Duck) !== 0;
        pose.air = (flags & Flag.Air) !== 0;
        pose.safe = (flags & Flag.Safe) !== 0;
        pose.held = r[8]! - 1;
        pose.bag = pose.held >= 0;
        pose.speed = (near ? mix(ra[9]!, rb[9]!, t) : r[9]!) / 16;
        pose.loot = r[10]! - 1;
        pose.cls = r[11]!;
        pose.lamp = (flags & Flag.Lamp) !== 0;
        pose.pitch = (near ? mix(ra[12]!, rb[12]!, t) : r[12]!) / ANG;
      } else if (pose.seen) {
        pose.x += (this.drift[i * 2]! * dt) / 1000;
        pose.y += (this.drift[i * 2 + 1]! * dt) / 1000;
      }
      if (i === this.slot && me) {
        pose.local = pose.seen = true;
        pose.vis = 1;
        pose.face = me.face;
        pose.pitch = fromTurn(aim.pitch) > Math.PI ? fromTurn(aim.pitch) - 2 * Math.PI : fromTurn(aim.pitch);
        pose.st = me.st;
        pose.k = me.k;
        pose.pdir = me.pdir;
        pose.duck = me.duck === 1;
        pose.air = !me.ground;
        pose.speed = Math.hypot(me.vx, me.vy);
        pose.loot = me.loot;
        pose.bag = bag;
        pose.cls = me.cls;
        pose.lamp = me.lamp === 1;
        pose.x = me.x;
        pose.y = me.y;
        pose.z = me.z;
      }
      actors.push(pose);
    }
    for (let i = 0; i < SLOTS; i++) {
      const ra = from[AT_THINGS + i]!;
      const rb = to[AT_THINGS + i]!;
      const r = t < 0.5 ? ra : rb;
      if (!r[0]) continue;
      const near = ra !== rb && ra[0] && rb[0] && Math.hypot(ra[1]! - rb[1]!, ra[2]! - rb[2]!) < 1.6 * LOW;
      const o = (this.thingPoses[i] ??= { slot: i, k: -1, x: 0, y: 0, z: 0, dir: 0 });
      o.k = r[0]! - 1;
      o.x = (near ? mix(ra[1]!, rb[1]!, t) : r[1]!) / LOW;
      o.y = (near ? mix(ra[2]!, rb[2]!, t) : r[2]!) / LOW;
      o.z = (near ? mix(ra[3]!, rb[3]!, t) : r[3]!) / LOW;
      o.dir = near ? wrapped(ra[4]! / ANG, rb[4]! / ANG, t) : r[4]! / ANG;
      things.push(o);
    }

    // L'éclairage : mêmes lampes, mêmes torches, mêmes éclairs que les règles.
    const count = map.lamps.length;
    if (light.lamps.length !== count) (light.lamps = new Uint8Array(count)), (image.broken = new Uint8Array(count));
    const bits = to[AT_LAMPS]!;
    for (let i = 0; i < count; i++) (light.lamps[i] = (bits[Math.floor(i / 24)]! >> i % 24) & 1), (image.broken[i] = (bits[2 + Math.floor(i / 24)]! >> i % 24) & 1);
    for (let i = 0; i < MAX_TORCHES; i++) {
      const ra = from[AT_TORCHES + i]!;
      const rb = to[AT_TORCHES + i]!;
      const r = t < 0.5 ? ra : rb;
      if (!r[0]) continue;
      const slot = r[0]! - 1;
      const near = ra[0] === rb[0];
      const c = CLASSES[r[6]!]!.torch;
      if (!c) continue;
      const o = (this.beams[i] ??= { slot: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, range: 0, cos: 0, power: 0 });
      const mine = slot === this.slot ? this.poses[slot] : null;
      o.slot = slot;
      o.x = mine ? mine.x : (near ? mix(ra[1]!, rb[1]!, t) : r[1]!) / LOW;
      o.y = mine ? mine.y : (near ? mix(ra[2]!, rb[2]!, t) : r[2]!) / LOW;
      o.z = mine && me ? mine.z + eyeOf(me) - me.z - 0.15 : (near ? mix(ra[3]!, rb[3]!, t) : r[3]!) / LOW;
      o.yaw = mine ? fromTurn(aim.yaw) : near ? wrapped(ra[4]! / ANG, rb[4]! / ANG, t) : r[4]! / ANG;
      o.pitch = mine ? mine.pitch : (near ? mix(ra[5]!, rb[5]!, t) : r[5]!) / ANG;
      o.range = c.range;
      o.cos = Math.cos(c.half);
      o.power = c.power;
      light.torches.push(o);
    }
    for (let i = 0; i < MAX_GLOWS; i++) {
      const c = to[AT_GLOWS + i]!;
      if (!c[3]) continue;
      const o = (this.glowPoses[i] ??= { x: 0, y: 0, z: 0, r: 0, power: 0, kind: 0, left: 0 });
      o.x = c[0]! / LOW;
      o.y = c[1]! / LOW;
      o.z = c[2]! / LOW;
      o.kind = c[3] - 1;
      o.left = c[4]!;
      o.r = o.kind ? FLARE.r : 5.5;
      o.power = (o.kind ? FLARE.power : 0.9) * Math.min(1, o.left / 5);
      glows.push(o);
      light.flashes.push(o);
    }
    image.gates = gates;
    const row = latest[AT_PRIZES]!;
    prizes.length = 0;
    for (let i = 0; i < MAX_PRIZES; i++) {
      const at = row[i * PRIZE_W]! - 1;
      if (at < 0) continue;
      const p = (this.prizePoses[i] ??= { at: 0, st: 0, x: 0, y: 0, z: 0, by: -1, back: false, look: 0, leds: 0 });
      const home = map.pool[at]!;
      p.at = at;
      p.st = row[i * PRIZE_W + 1]!;
      p.by = row[i * PRIZE_W + 5]! - 1;
      p.back = (row[i * PRIZE_W + 6]! & 1) === 1;
      p.look = lookOf(row[i * PRIZE_W + 6]!);
      p.leds = latest[AT_LOCKS]![i]!;
      const holder = p.st === Prize.Carried ? actors.find((o) => o.seen && (o.slot === this.slot ? o.bag && p.by === o.slot : o.held === i)) : undefined;
      if (holder) p.by = holder.slot;
      const down = p.st === Prize.Ground;
      p.x = holder ? holder.x : down ? row[i * PRIZE_W + 2]! / LOW : home.x;
      p.y = holder ? holder.y : down ? row[i * PRIZE_W + 3]! / LOW : home.y;
      p.z = holder ? holder.z : down ? row[i * PRIZE_W + 4]! / LOW : home.z;
      prizes.push(p);
      if (!down && !holder) continue;
      // Au pas, l'objet ne luit plus : son porteur le voit s'éteindre.
      if (holder && !gleams(holder.speed)) continue;
      const spark = this.sparks[i]!;
      spark.x = p.x;
      spark.y = p.y;
      spark.z = p.z + 0.9;
      light.flashes.push(spark);
    }
    image.leds = latest[AT_LOCKS]!.slice(MAX_PRIZES);
    this.appear(image, sight);

    image.tick = tick;
    image.map = map;
    image.phase = g[0]!;
    image.phaseEnd = g[1]!;
    image.round = g[2]!;
    image.rounds = g[10]!;
    Object.assign(image, readExits(g[4]!));
    image.lives = g[5]!;
    image.livesMax = g[12]!;
    image.cut = g[9] === 1;
    image.cuttable = g[13] === 1;
    image.eventOn = g[6]!;
    image.eventEnd = g[7]!;
    image.humans = g[11]!;
    return image;
  }

  /** La ligne où cet adversaire se montrera d'ici un instant, si je l'ai déjà reçue. */
  private ahead(i: number, { coming, tick }: Sight): Row | null {
    for (const s of coming) {
      if (s.tick - tick > EARLY) return null;
      const r = s.rows[AT_ACTORS + i]!;
      if (!(r[0]! & Flag.Seen)) continue;
      // Encore en train de s'effacer ailleurs : on le laisse finir, il ne saute pas d'une place à l'autre.
      const pose = this.poses[i];
      return pose && this.vis[i]! > 0.01 && Math.hypot(r[1]! / LOW - pose.x, r[2]! / LOW - pose.y) > 1 ? null : r;
    }
    return null;
  }

  /** Les adversaires apparaissent et s'effacent, selon la lumière et la distance. Rien ici ne montre qui que le serveur ne m'a pas envoyé. */
  private appear(s: Scene, { me, map, space, team, dt }: Sight): void {
    for (const p of s.actors) {
      if (this.slot < 0 || p.slot === this.slot || p.team === team) continue;
      const known = this.known[p.slot]!;
      let clear = 0;
      if (known !== "no" && me) {
        const field = fieldOf(map);
        field.moving = space.extra;
        const h = heightOf({ k: p.k, duck: p.duck ? 1 : 0, st: p.st });
        const light = Math.max(field.at(p.x, p.y, p.z + h * 0.8, s.light), field.at(p.x, p.y, p.z + h * 0.35, s.light));
        const { night } = CLASSES[me.cls]!;
        // Un voleur voit de loin la lampe d'un vigile, et celui qui la tient.
        const beacon = night > 0 && p.lamp && p.st !== St.Down && CLASSES[p.cls]!.torch;
        clear = beacon ? 1 : clearOf(light, Math.hypot(p.x - me.x, p.y - me.y, p.z - me.z), reachOf(p.team, p.bag, p.speed), p.bag ? 2 : 0.7, night);
      }
      p.vis = this.vis[p.slot] = reveal(this.vis[p.slot]!, known, clear, dt);
      p.seen = p.vis > 0.01;
    }
  }
}
