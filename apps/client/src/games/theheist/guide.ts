import { CLASSES, LIT, Phase, Prize, St, Team, type ActorPose, type Scene } from "@tripot/shared/theheist";
import { Lessons } from "../common/lessons.js";

/*
 * Apprendre TheHeist en jouant : chaque règle se dit au moment où elle sert, en une phrase, une seule fois. Un conseil ne parle que de ce que le joueur
 * a déjà sous les yeux : il n'apprend rien sur l'autre camp.
 */

export type Lesson = "lumiere" | "pas" | "interrupteur" | "vitrine" | "butin" | "vies" | "dos" | "jeton" | "voir" | "indice" | "cache" | "porteur" | "sol" | "rallumer" | "plan" | "touches" | "vue" | "badge" | "voyants" | `pouvoir${0 | 1 | 2 | 3}`;
export const LESSONS: Record<Lesson, string> = {
  lumiere: "Dans la lumière, les vigiles te voient : reste dans le noir.",
  pas: "Courir s'entend et se voit : tiens [walk] pour te faire oublier.",
  interrupteur: "Éteindre ici cache ton camp, mais prévient les vigiles.",
  vitrine: "Forcer une vitrine prend du temps, et les vigiles sont prévenus.",
  butin: "Le butin luit et tinte quand tu cours : au pas, il se tait.",
  vies: "Chaque chute coûte du temps à ton équipe.",
  dos: "De face, un vigile tire mieux que toi : passe dans son dos.",
  jeton: "[drop] lance un jeton : le bruit attire les vigiles.",
  voir: "Tu ne vois un voleur que dans la lumière, ou tout près.",
  indice: "Une porte ouverte, une grille déplacée : quelqu'un est passé.",
  cache: "Le voleur se cache avec le butin : fouille les coins sombres.",
  porteur: "Le butin luit quand on court : coupe la route vers la sortie ouverte.",
  sol: "Touche le butin au sol : il revient à sa vitrine.",
  rallumer: "Un interrupteur rallume la zone.",
  touches: "[move] : bouger. [jump] : sauter, grimper. [duck] : s'accroupir.",
  plan: "Tiens [plan] : la carte, ton équipe, ce que tu sais faire.",
  vue: "[view] : voir par les yeux, ou par-dessus l'épaule.",
  badge: "Ton badge déverrouille ce que tu gardes : ne reste pas planté.",
  voyants: "Voyants allumés : un vigile est resté là, la serrure cède plus vite.",
  pouvoir0: "[alt] tire une fusée : elle éclaire l'endroit visé.",
  pouvoir1: "[alt] charge droit devant : le voleur touché est sonné.",
  pouvoir2: "[alt] prend l'apparence d'un objet : ne bouge plus.",
  pouvoir3: "[alt] coupe les lampes autour de toi, quinze secondes.",
};
const KEYS = Object.keys(LESSONS) as Lesson[];

export interface Moment {
  s: Scene;
  me: ActorPose;
  /** Lumière reçue, 0 à 1 et plus. */
  lit: number;
  /** Secondes de jeu dans cette manche. */
  age: number;
  /** Le jeton, le pouvoir sont prêts. */
  coin: boolean;
  power: boolean;
  /** Je viens de revenir. */
  back: boolean;
  /** Un voyant vient de s'allumer sous mes yeux. */
  led: boolean;
  /** Je viens de remarquer un passage ouvert. */
  clue: boolean;
}

const flat = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Le conseil utile maintenant, parmi ceux qu'il ignore. Le plus pressant d'abord. */
export function lessonFor(m: Moment, needs: (l: Lesson) => boolean): Lesson | null {
  const { s, me } = m;
  if (!me.local || s.phase !== Phase.Play || me.st === St.Down || me.st === St.Stun) return null;
  const level = (z: number): boolean => Math.abs(z - me.z) < 1.5;
  const near = (r: number): boolean => s.actors.some((a) => a.team !== me.team && a.seen && a.st !== St.Down && level(a.z) && flat(a, me) < r);
  const at = s.map.switches.find((q) => level(q.z) && flat(q, me) < 2.5);
  const on = !!at && s.map.lamps.some((l, i) => l.zone === at.zone && l.mains && s.light.lamps[i]);
  const home = s.prizes.some((p) => p.st === Prize.Home && level(s.map.pool[p.at]!.z) && flat(s.map.pool[p.at]!, me) < 3);
  const thief = me.team === Team.Thief;
  const say: [Lesson, boolean][] = thief
    ? [
        ["butin", me.bag],
        ["vies", m.back],
        ["voyants", home && s.prizes.some((p) => p.st === Prize.Home && p.leds > 0 && flat(s.map.pool[p.at]!, me) < 3)],
        ["vitrine", home],
        ["lumiere", me.k < 0 && m.lit >= LIT],
        ["pas", me.speed > 3 && near(14)],
        ["interrupteur", on && !s.cut],
        ["dos", !me.bag && me.k < 0 && near(5)],
        ["jeton", !me.bag && m.coin && m.lit < LIT && near(12)],
      ]
    : [
        ["sol", s.prizes.some((p) => p.st === Prize.Ground)],
        ["badge", m.led],
        ["cache", s.exit < 0 && s.prizes.some((p) => p.st === Prize.Carried)],
        ["porteur", s.exit >= 0 && s.prizes.some((p) => p.st === Prize.Carried)],
        ["indice", m.clue],
        ["voir", m.age > 2],
        ["rallumer", !!at && !on && !s.cut],
      ];
  // Pour qui débute, et une seule fois : le chemin depuis la rue laisse le temps de lire.
  say.push(["touches", m.age > 0.6], ["plan", m.age > 14], ["vue", m.age > 40], [`pouvoir${me.cls as 0 | 1 | 2 | 3}`, m.age > 24 && m.power && !me.bag && me.k < 0 && !!CLASSES[me.cls]]);
  return say.find(([l, now]) => now && needs(l))?.[0] ?? null;
}

/** Le temps de lire une phrase (ms), et de souffler entre deux. */
const READ = 5200;
const REST = 9000;
/** Vu moins longtemps, il n'est pas appris : il reviendra. */
const ENOUGH = 2600;

export class Guide {
  private readonly known = new Lessons<Lesson>("tripot.theheist.conseils", Object.fromEntries(KEYS.map((k) => [k, 1])) as Record<Lesson, number>);
  private shown: Lesson | null = null;
  private since = 0;
  private next = 0;

  /** Le conseil à montrer, ou rien. `quiet` : l'écran dit déjà autre chose. */
  update(m: Moment, quiet: boolean, now: number): Lesson | null {
    if (this.shown) {
      const seen = now - this.since;
      const over = quiet || seen > READ || m.me.st === St.Down || !this.known.needs(this.shown);
      if (!over) return this.shown;
      if (seen > ENOUGH) this.known.learn(this.shown), (this.next = now + REST);
      this.shown = null;
    }
    if (quiet || now < this.next) return null;
    this.shown = lessonFor(m, (l) => this.known.needs(l));
    this.since = now;
    return this.shown;
  }
}
