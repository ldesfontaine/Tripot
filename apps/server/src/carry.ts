import { deflateSync, inflateSync } from "node:zlib";
import { getGame, type Action, type CarryView, type GameId, type GamePlayer, type GroupPing, type IceServer, type LinksReport, type ServerMessage, type Signal } from "@tripot/shared";
import { CopyParts, MAX_COPY, TokenBucket, fresher, readCopy, readTable, settleTable, toText, type Carriable, type Copy as Saved, type Table } from "@tripot/shared/carry";
import { jourDePaieCarry } from "@tripot/shared/carry/jour-de-paie";
import { monoflopCarry } from "@tripot/shared/carry/monoflop";
import { heistCarry } from "@tripot/shared/carry/theheist";
import { stickCarry } from "@tripot/shared/carry/thestick";
import type { Lobby, Rejection, Room, Session } from "./lobby.js";
import { KeyedBuckets } from "./rateLimit.js";

/*
 * L'arbitre des parties portées par un joueur. Il décide seul de qui porte, numérote chaque passage de main, garde une copie de la partie et
 * reprend quand personne d'autre ne peut. Il ne croit rien de ce que dit un joueur, porteur compris : une copie n'est relue, bornée, que s'il en
 * a besoin. Plan : docs/etudes/ami-hote-plan.md.
 */

/** Jeux qui savent voyager. */
const GAMES: Partial<Record<GameId, Carriable>> = { thestick: stickCarry, theheist: heistCarry, monoflop: monoflopCarry, "jour-de-paie": jourDePaieCarry };

/** Une copie du porteur date d'au plus une seconde : au-delà de ça, vu d'ici, il ne vit plus. */
const ALIVE_MS = 1400;
/** Sa connexion d'ici vient de tomber et tous ne se plaignent pas : la partie passe peut-être encore. On laisse ce temps à un seul témoin. */
const WITNESS_MS = 3000;
/** Un joueur présent mais pas relié : le temps de répondre à la demande, ou de se relier. */
const JOIN_MS = 20_000;
/** Une copie plus vieille que ça ne suffit plus pour reprendre : le remplaçant en a une meilleure. */
const STALE_MS = 1500;
/** Vivant vu d'ici mais inaudible pour tous, ou pour un seul : le temps de se relier, puis retour au serveur. */
const ALL_DEAF_MS = 3000;
const ONE_DEAF_MS = 8000;
/** Premier signe de vie d'un nouveau porteur, et dernière copie de celui qui rend la main. */
const START_MS = 4000;
/**
 * Au lancement, sa page charge aussi le décor et peut rester figée longtemps sur une machine lente : l'ouvrier joue, mais ses copies passent par elle.
 * Les autres chargent aussi, et se disent sourds à tort. S'il ne peut vraiment pas, son ouvrier le dit aussitôt ; l'hôte, lui, reprend la partie d'un clic.
 */
const LAUNCH_MS = 30_000;
const FINAL_MS = 1500;
/** Temps laissé pour dire oui, puis pour se relier. */
const ANSWER_MS = 120_000;
const LINK_MS = 15_000;

interface Copy {
  bytes: Uint8Array;
  at: number;
  /** Passage de main pendant lequel elle a été faite. */
  term: number;
}

interface Carry {
  term: number;
  by: string;
  /** Remplaçant désigné : lui seul reçoit les copies en direct. */
  next: string;
  chosen: string;
  trying: { who: string; since: number; linking: number } | null;
  asked: boolean;
  agreed: Map<string, 0 | 1 | 2>;
  /** Ce que chacun dit de ses liaisons : vers qui, et l'aller-retour. */
  links: Map<string, Map<string, number>>;
  quiet: Map<string, { level: number; since: number }>;
  note: string;
  hands: string[];
  seats: GamePlayer[];
  /** Quand la partie est partie d'ici. */
  lent: number;
  /** Depuis quand ce porteur porte ; a-t-il donné signe de vie. */
  since: number;
  heard: boolean;
  /** Temps qu'on lui laisse pour ce premier signe. */
  patience: number;
  copy: Copy | null;
  /** Celle d'avant, si la dernière était illisible. */
  spare: Copy | null;
  parts: CopyParts;
  /** La partie revient ici : on attend la dernière copie de qui l'avait, ou celle du remplaçant. `then` : à qui elle repart ensuite. */
  /** `spare` : elle vient du remplaçant, pas de celui qui portait. */
  awaiting: { from: string; term: number; until: number; then: string; spare: boolean } | null;
  /** Présents mais pas reliés au porteur, et depuis quand. */
  apart: Map<string, number>;
  /** N'ont pas su porter cette partie. */
  failed: Set<string>;
  /** Le résultat a été annoncé comme venant d'un joueur. */
  told: boolean;
  /** Le serveur a redémarré, et celui qui porte n'a pas encore redonné signe de vie. */
  rebooted: boolean;
  /** Dernière copie relue pour l'enregistrer : elle ne se relit pas à chaque sauvegarde. */
  read: { bytes: Uint8Array; table: Table | null; at: number } | null;
  /** Mise en relation : tant de messages de l'un à l'autre. */
  pairs: KeyedBuckets;
  /** Dernière vue envoyée : on ne redit que ce qui change. */
  shown: string;
}

/** Ce qui survit à un redémarrage : un plateau continue chez celui qui le porte pendant que le serveur est absent. */
export interface KeptCarry {
  term: number;
  by: string;
  chosen: string;
  asked: boolean;
  agreed: [string, 0 | 1 | 2][];
  hands: string[];
  seats: GamePlayer[];
  /** La fin a déjà été annoncée. */
  told: boolean;
  /** Où en était la copie enregistrée : après l'arrêt, une plus vieille ne la remplace pas. */
  at: number;
}

export interface CarryDeps {
  lobby: () => Lobby;
  /** L'option du site. */
  enabled: () => boolean;
  ice: () => Promise<IceServer[]>;
  send: (session: string, msg: ServerMessage) => void;
  /** Aller-retour habituel d'un joueur avec le serveur (ms). */
  trip: (session: string) => number | null;
  rng: (n: number) => number;
  now?: () => number;
  say?: (line: string) => void;
}

export class Carriers {
  private readonly rooms = new WeakMap<Room, Carry>();
  private readonly buckets = new WeakMap<Session, TokenBucket>();
  private readonly due = new Set<Room>();

  constructor(private readonly deps: CarryDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  private of(room: Room): Carry {
    let c = this.rooms.get(room);
    if (!c) {
      c = {
        term: 0, by: "", next: "", chosen: "", trying: null, asked: false, agreed: new Map(), links: new Map(), quiet: new Map(), note: "", hands: [], seats: [],
        lent: 0, since: 0, heard: false, patience: START_MS, copy: null, spare: null, parts: new CopyParts(), awaiting: null, apart: new Map(), failed: new Set(), told: false, rebooted: false, read: null, shown: "", pairs: new KeyedBuckets(24, 3, () => this.now()),
      };
      this.rooms.set(room, c);
    }
    return c;
  }

  private name(id: string): string {
    return this.deps.lobby().sessions.get(id)?.name ?? "?";
  }
  private here(id: string): boolean {
    return this.deps.lobby().sessions.get(id)?.connected ?? false;
  }
  private online(room: Room): string[] {
    return room.players.filter((id) => this.here(id));
  }

  /** La partie tourne ailleurs, ou en revient : le serveur ne la fait pas avancer et n'en montre rien. */
  away(room: Room): boolean {
    const c = this.rooms.get(room);
    return !!c && (c.by !== "" || c.awaiting !== null);
  }

  // --- Ce que la salle en voit ------------------------------------------------------------------------

  private ping(c: Carry, a: string, b: string): number | null {
    const [x, y] = [c.links.get(a), c.links.get(b)];
    const [p, q] = [x?.get(b), y?.get(a)];
    // Quand les deux parlent, il faut que les deux se voient.
    if ((x && p === undefined) || (y && q === undefined)) return null;
    // Le moins bon des deux : personne ne se fait passer pour plus proche qu'il n'est.
    return p === undefined ? (q ?? null) : q === undefined ? p : Math.max(p, q);
  }

  private group(room: Room, c: Carry, who: string): GroupPing | null {
    const trips = this.online(room).filter((id) => id !== who).map((id) => (who === "" ? this.deps.trip(id) : this.ping(c, who, id)));
    if (!trips.length || trips.some((t) => t === null)) return null;
    const list = trips as number[];
    // Arrondi : un conseil, et la salle n'est pas renvoyée à chaque milliseconde.
    const round = (v: number) => (v < 20 ? Math.round(v) : v < 100 ? Math.round(v / 5) * 5 : Math.round(v / 20) * 20);
    return { mean: round(list.reduce((a, b) => a + b, 0) / list.length), worst: round(Math.max(...list)) };
  }

  view(room: Room): CarryView | null {
    if (!this.deps.enabled() || !GAMES[room.game]) return null;
    const c = this.of(room);
    const pings: Record<string, GroupPing> = {};
    for (const id of c.asked ? ["", ...this.online(room)] : [""]) {
      const g = this.group(room, c, id);
      if (g) pings[id] = g;
    }
    return {
      term: c.term, by: c.by, next: (c.next = c.by ? this.heir(room, c) : ""), chosen: c.chosen, asked: c.asked, note: c.note, hands: [...c.hands], seats: this.seatsOf(room, c), pings,
      trying: c.trying && { who: c.trying.who, waiting: this.silent(room, c, c.trying.who) },
      agreed: Object.fromEntries(c.agreed),
    };
  }

  /** Ping de ce joueur avec celui qui héberge ; null : c'est le serveur, ou leur liaison n'est pas mesurée. */
  pingOf(room: Room, id: string): number | null {
    const c = this.rooms.get(room);
    if (!c?.by) return null;
    return id === c.by ? 0 : this.ping(c, c.by, id);
  }

  /** Redit la salle si ce qu'on en montre a changé. */
  private refresh(room: Room, c: Carry): void {
    if (c.shown && JSON.stringify(this.view(room)) !== c.shown) this.deps.lobby().refresh(room);
  }

  // --- Ce que l'hôte et les joueurs demandent -----------------------------------------------------------

  act(room: Room, s: Session, a: Extract<Action, { t: "room.carrier" | "room.measure" | "room.link" }>): Rejection {
    if (!this.view(room)) return { code: "move_invalid", msg: "Les joueurs ne peuvent pas héberger sur ce site." };
    const c = this.of(room);
    if (a.t === "room.link") return this.answer(room, c, s, a.link, a.carry);
    c.note = "";
    if (a.t === "room.measure") {
      c.asked = true;
      this.forgetNo(c);
      return null;
    }
    if (a.who === "") {
      c.chosen = "";
      c.trying = null;
      if (c.by) this.give(room, c, "", true);
      // Plus rien à relier : les liens se ferment. Les accords restent, on ne redemandera pas.
      c.asked = false;
      c.links.clear();
      return null;
    }
    if (!room.players.includes(a.who) || !this.here(a.who)) return { code: "move_invalid", msg: "Cette personne n'est pas à table." };
    if (room.spectators.size) return { code: "move_invalid", msg: "Quelqu'un observe cette partie : elle reste sur le serveur." };
    c.asked = true;
    this.forgetNo(c);
    c.trying = { who: a.who, since: this.now(), linking: 0 };
    this.later(room);
    return null;
  }

  /** Un refus vaut pour la demande d'alors, pas pour la suivante. */
  private forgetNo(c: Carry): void {
    for (const [id, v] of c.agreed) if (v === 0) c.agreed.delete(id);
  }

  private answer(room: Room, c: Carry, s: Session, link: boolean, carry: boolean): Rejection {
    if (!c.asked) return { code: "move_invalid", msg: "Personne ne demande de se relier." };
    c.agreed.set(s.id, !link ? 0 : carry ? 2 : 1);
    if (!link) c.links.delete(s.id);
    const t = c.trying;
    if (t && !link) this.fail(c, `${s.name} préfère rester sur le serveur.`);
    else if (t?.who === s.id && !carry) this.fail(c, `${s.name} ne peut pas héberger la partie.`);
    if (link) this.invite(s.id);
    this.later(room);
    return null;
  }

  private fail(c: Carry, why: string): void {
    c.trying = null;
    c.note = c.by ? why : `${why} La partie reste sur le serveur.`;
  }

  // --- Le cours d'une partie ------------------------------------------------------------------------------

  /** La partie vient d'être créée ici. Le choix fait à la main s'applique, s'il tient encore. */
  started(room: Room, seats: GamePlayer[]): void {
    // Même option éteinte : elle peut s'allumer en cours de partie.
    const c = this.of(room);
    Object.assign(c, { seats, hands: [], copy: null, spare: null, awaiting: null, told: false, rebooted: false, note: "" });
    c.failed.clear();
    if (!c.chosen || !this.view(room)) return;
    const why = this.refusal(room, c, c.chosen);
    if (why) c.note = `${why} La partie démarre sur le serveur.`;
    else this.give(room, c, c.chosen, true), (c.patience = LAUNCH_MS);
  }

  stopped(room: Room): void {
    const c = this.rooms.get(room);
    if (!c) return;
    if (c.by || c.awaiting) c.term++;
    Object.assign(c, { by: "", awaiting: null, copy: null, spare: null, hands: [], seats: [], told: false, rebooted: false });
    c.quiet.clear();
  }

  /** Quelque chose a bougé dans la salle : on y regarde juste après, la salle une fois en ordre. */
  changed(room: Room): void {
    const c = this.rooms.get(room);
    if (!c) return;
    c.shown = JSON.stringify(this.view(room));
    this.later(room);
  }

  private later(room: Room): void {
    if (!this.due.size) queueMicrotask(() => this.flush());
    this.due.add(room);
  }

  private flush(): void {
    const rooms = [...this.due];
    this.due.clear();
    for (const room of rooms) this.look(room);
  }

  /** Quatre fois par seconde. */
  tick(): void {
    for (const room of this.deps.lobby().rooms.values()) this.look(room);
  }

  private look(room: Room): void {
    const c = this.rooms.get(room);
    if (!c || !this.deps.lobby().rooms.has(room.code)) return;
    this.deps.lobby().guard(room, () => {
      if (!this.deps.enabled() || !GAMES[room.game]) this.close(room, c);
      else {
        for (const id of [...c.agreed.keys(), ...c.links.keys()]) if (!room.players.includes(id) && !room.waiting.has(id)) c.agreed.delete(id), c.links.delete(id);
        // Coupé d'ici, ce qu'il disait ne vaut plus : à son retour, il le redit.
        for (const id of [...c.links.keys(), ...c.quiet.keys()]) if (!this.here(id)) c.links.delete(id), c.quiet.delete(id);
        this.judge(room, c);
        this.tryOut(room, c);
        if (c.chosen && !room.players.includes(c.chosen)) (c.chosen = ""), (c.note ||= "L'hébergeur choisi n'est plus à table : le serveur hébergera la prochaine partie.");
      }
      if (c.awaiting && this.now() > c.awaiting.until) this.adopt(room, c);
      this.announce(room, c);
    });
    this.refresh(room, c);
  }

  /** L'option vient d'être éteinte, ou le jeu ne voyage pas : tout revient ici. */
  private close(room: Room, c: Carry): void {
    if (c.by) this.give(room, c, "", true);
    Object.assign(c, { chosen: "", trying: null, asked: false, note: "" });
    c.agreed.clear();
    c.links.clear();
  }

  /** Qui n'a pas encore répondu. D'accord pour se relier mais pas pour porter : on le lui demande, et ses liens restent. */
  private silent(room: Room, c: Carry, who: string): string[] {
    return this.online(room).filter((id) => !c.agreed.get(id) || (id === who && c.agreed.get(id) !== 2));
  }

  private tryOut(room: Room, c: Carry): void {
    const t = c.trying;
    if (!t || c.awaiting) return;
    if (!room.players.includes(t.who) || !this.here(t.who)) return this.fail(c, "Il n'est plus là.");
    const silent = this.silent(room, c, t.who);
    if (silent.length) {
      t.linking = 0;
      if (this.now() - t.since > ANSWER_MS) this.fail(c, `${silent.map((id) => this.name(id)).join(", ")} : pas de réponse.`);
      return;
    }
    const why = this.refusal(room, c, t.who);
    if (!why) {
      c.trying = null;
      c.chosen = t.who;
      this.deps.say?.(`salle ${room.code} : liaisons directes en place`);
      if (room.phase === "playing" && room.state !== null && c.by !== t.who && !this.finished(room)) this.give(room, c, t.who, true);
      return;
    }
    t.linking ||= this.now();
    if (this.now() - t.linking > LINK_MS) this.fail(c, why);
  }

  /** Son compte est supprimé : les places et le récit de cette partie l'appellent autrement. Une copie relue prend ses noms dans les places. */
  forget(room: Room, id: string, name: string, as: string): void {
    const c = this.rooms.get(room);
    if (!c) return;
    c.seats = c.seats.map((p) => (p.id === id ? { ...p, name: as } : p));
    c.hands = c.hands.map((n) => (n === name ? as : n));
    if (c.note.includes(name)) c.note = "";
    c.read = null;
  }

  /** Ce qui empêche ce joueur de porter, en une phrase ; vide : tout va bien. */
  private refusal(room: Room, c: Carry, who: string): string {
    if (room.spectators.size) return "Quelqu'un observe la partie.";
    if (!room.players.includes(who) || !this.here(who)) return `${this.name(who)} n'est pas là.`;
    if (c.agreed.get(who) !== 2) return `${this.name(who)} n'a pas dit oui.`;
    const cut = this.online(room).filter((id) => id !== who && this.ping(c, who, id) === null);
    return cut.length ? `La liaison directe ne passe pas entre ${this.name(who)} et ${cut.map((id) => this.name(id)).join(", ")}.` : "";
  }

  private finished(room: Room): boolean {
    const { engine, realtime } = getGame(room.game);
    return room.state !== null && ((engine ?? realtime)?.isOver(room.state as never) ?? false);
  }

  /** Le porteur est-il encore là ? Sinon, à qui le tour. */
  private judge(room: Room, c: Carry): void {
    const { by } = c;
    if (!by) return;
    const now = this.now();
    if (!room.players.includes(by)) return this.pass(room, c, `${c.hands.at(-1)} est parti.`);
    const online = this.here(by);
    const others = this.online(room).filter((id) => id !== by);
    if (!c.heard && now - c.since > c.patience) {
      c.failed.add(by);
      return this.pass(room, c, `${this.name(by)} n'a pas pu héberger la partie.`);
    }
    if (this.apart(room, c, others)) return;
    const state = others.map((id) => c.quiet.get(id) ?? { level: 0, since: now });
    if (state.some((q) => q.level === 3)) {
      c.failed.add(by);
      return this.give(room, c, "", true, `Ce qu'envoyait ${this.name(by)} n'était pas lisible.`);
    }
    if (!others.length) return;
    const deaf = state.filter((q) => q.level === 2);
    // Il vient de prendre la main : on lui laisse le temps de se faire entendre.
    const alive = online && (!c.heard || (c.copy !== null && now - c.copy.at < ALIVE_MS));
    const gone = online ? 0 : now - (this.deps.lobby().sessions.get(by)?.disconnectedAt ?? 0);
    const doubt = state.filter((q) => q.level > 0).length;
    if ((!online && (doubt === others.length || (doubt && gone > WITNESS_MS))) || (!alive && deaf.length === others.length)) return this.pass(room, c, `${this.name(by)} est coupé.`);
    // Il vit, vu d'ici : la liaison est en cause, pas lui. Le serveur, tout le monde l'entend.
    const long = (ms: number) => deaf.some((q) => now - q.since > ms);
    if (c.heard && ((deaf.length === others.length && long(ALL_DEAF_MS)) || long(ONE_DEAF_MS))) this.give(room, c, "", true, "Une liaison directe s'est coupée.");
  }

  /** Un joueur est là mais ne peut pas jouer : il n'a pas dit oui, ou sa liaison ne se fait pas. On patiente, puis tout le monde revient au serveur, où il entend. */
  private apart(room: Room, c: Carry, others: string[]): boolean {
    const now = this.now();
    const out = others.filter((id) => !c.agreed.get(id) || this.ping(c, c.by, id) === null);
    for (const id of c.apart.keys()) if (!out.includes(id)) c.apart.delete(id);
    for (const id of out) c.apart.has(id) || c.apart.set(id, now);
    const no = out.find((id) => c.agreed.get(id) === 0);
    const late = out.find((id) => now - c.apart.get(id)! > JOIN_MS);
    if (no) this.give(room, c, "", true, `${this.name(no)} préfère rester sur le serveur.`);
    else if (late) this.give(room, c, "", true, `${this.name(late)} n'arrive pas à rejoindre ${this.name(c.by)}.`);
    return !!(no ?? late);
  }

  /** Qui prendrait la suite : d'accord pour porter, relié à tous les autres, et le plus proche d'eux. "" : le serveur. */
  private heir(room: Room, c: Carry): string {
    const rest = this.online(room).filter((id) => id !== c.by);
    const far = (id: string): number => (rest.includes(id) && c.agreed.get(id) === 2 && !c.failed.has(id) ? rest.reduce((s, o) => s + (o === id ? 0 : (this.ping(c, id, o) ?? Infinity)), 0) : Infinity);
    const best = rest.reduce((a, b) => (far(b) < far(a) ? b : a), "");
    // Il a déjà les copies : on n'en change que pour quelqu'un de nettement plus proche.
    return c.next && c.next !== c.by && far(c.next) <= far(best) * 1.5 + 50 && far(c.next) < Infinity ? c.next : best;
  }

  private pass(room: Room, c: Carry, why: string): void {
    this.give(room, c, this.heir(room, c), false, why);
  }

  /** La partie change de main. `planned` : celui qui la rend est là pour donner sa dernière copie. */
  private give(room: Room, c: Carry, to: string, planned: boolean, why = ""): void {
    const from = c.by;
    if (to === from) return;
    const now = this.now();
    // Le serveur a redémarré et celui qui portait n'est pas revenu : comme toute partie d'avant l'arrêt, elle attend que l'hôte la relance.
    if (c.rebooted) this.halt(room, c);
    // Celui qui porte ne nous parle plus depuis un moment, mais la partie, elle, continuait : le remplaçant en a une copie fraîche.
    // Pour un plateau, un seul coup de retard compte.
    const next = from && !this.here(from) && (GAMES[room.game]!.def.engine || now - (c.copy?.at ?? 0) > STALE_MS) ? this.heir(room, c) : "";
    if (from === "" && room.state !== null) c.copy = { bytes: deflateSync(toText({ term: c.term, at: 0, state: this.packed(room) } satisfies Saved)), at: now, term: c.term };
    // On ne confie que ce qu'on saurait reprendre.
    if (from === "" && (!c.copy || !this.revive(room, c, c.copy.bytes))) return void (c.note = "Cette partie ne peut pas changer de main : elle reste sur le serveur.");
    if (from === "") c.lent = now;
    const old = c.term++;
    Object.assign(c, { by: to, since: now, heard: false, patience: START_MS, parts: new CopyParts(), awaiting: null });
    c.quiet.clear();
    c.apart.clear();
    if (why) c.note = `${why} ${to ? `${this.name(to)} héberge la suite.` : "La partie continue sur le serveur."}`;
    this.deps.say?.(`salle ${room.code} : passage ${c.term}, ${to ? "un joueur porte la partie" : "la partie revient au serveur"}${why ? " après une coupure" : ""}`);
    if (next && next !== to) {
      Object.assign(c, { by: "", awaiting: { from: next, term: old, until: now + FINAL_MS, then: to, spare: true } });
      this.deps.send(next, { t: "spare", term: old });
    } else if (to) {
      c.hands.push(this.name(to));
      this.entrust(room, c, planned && from && this.here(from) ? from : "");
    } else if (planned && this.here(from)) c.awaiting = { from, term: old, until: now + FINAL_MS, then: "", spare: false };
    else return this.adopt(room, c);
    this.deps.lobby().refresh(room);
  }

  private packed(room: Room): unknown {
    const game = GAMES[room.game]!;
    return game.def.engine ? this.deps.lobby().tableOf(room) : game.save(room.state);
  }

  /** Places de la partie en cours. Après un redémarrage, un plateau se souvient de ses joueurs. */
  private seatsOf(room: Room, c: Carry): GamePlayer[] {
    if (!c.seats.length && room.state !== null && GAMES[room.game]?.def.engine) c.seats = (room.state as { players: GamePlayer[] }).players.map(({ id, name, color }) => ({ id, name, color }));
    return c.seats;
  }

  /** La copie d'ici suffit pour partir ; le remplaçant en a souvent une plus fraîche, reçue en direct. */
  private entrust(room: Room, c: Carry, from = ""): void {
    if (c.copy) this.deps.send(c.by, { t: "carry", term: c.term, copy: Buffer.from(c.copy.bytes).toString("base64"), made: c.copy.term, from, known: this.deps.lobby().numbers(room) });
  }

  /** Le serveur reprend la partie de la dernière copie. */
  private adopt(room: Room, c: Carry): void {
    const who = c.hands.at(-1) ?? "?";
    const then = c.awaiting?.then ?? "";
    Object.assign(c, { by: "", awaiting: null });
    const back = (c.copy && this.revive(room, c, c.copy.bytes)) ?? (c.spare && this.revive(room, c, c.spare.bytes));
    c.copy = c.spare = null;
    if (!back) {
      // Aucune copie lisible : il reste la partie telle qu'elle était quand on l'a confiée.
      if (room.state === null) return;
      const engine = GAMES[room.game]?.def.engine;
      const then = { state: engine?.shiftTime?.(room.state, this.now() - c.lent) ?? room.state };
      this.leavers(room, c, then);
      // Personne n'a fait attendre la partie pendant qu'elle était ailleurs : chacun a tout son temps.
      this.deps.lobby().adopt(room, then.state, engine && { game: then.state, seq: room.seq, done: room.done, since: {}, asleep: [...room.asleep], pausedAt: 0 });
      return this.deps.lobby().say(room, `La partie hébergée par ${who} n'a pas pu être reprise là où elle en était : elle repart du moment où on la lui a confiée.`);
    }
    this.leavers(room, c, back);
    this.deps.lobby().adopt(room, back.state, back.table);
    if (then && !this.refusal(room, c, then)) this.give(room, c, then, true);
  }

  private halt(room: Room, c: Carry): void {
    c.rebooted = false;
    if (!room.paused) Object.assign(room, { paused: true, pausedAt: this.now() });
  }

  private leavers(room: Room, c: Carry, back: { state: unknown }): void {
    for (const p of c.seats) if (!room.players.includes(p.id)) this.absent(room, back, p.id);
  }
  /** Parti pendant que la partie était ailleurs : comme s'il partait maintenant. */
  private absent(room: Room, back: { state: unknown }, id: string): void {
    const { engine, realtime } = GAMES[room.game]!.def;
    if (realtime) return realtime.forfeit?.(back.state, id);
    // Avec le tour automatique, la salle le sait déjà : la partie joue pour lui.
    if ((room.settings as { leaveMode?: string }).leaveMode !== "bankrupt") return;
    back.state = engine!.forfeit?.(back.state, id, { rng: this.deps.rng, now: this.now() })?.state ?? back.state;
  }

  /** Dernier coup de ce joueur que contient un plateau revenu d'ailleurs. */
  doneOf(room: Room, id: string): number | undefined {
    return this.rooms.get(room)?.hands.length && GAMES[room.game]?.def.engine ? (room.done[id] ?? 0) : undefined;
  }

  /** Ce qu'on garde sur le disque. */
  keep(room: Room): KeptCarry | null {
    const c = this.rooms.get(room);
    if (!c || (!c.asked && !c.term)) return null;
    this.saved(room);
    return { at: c.read?.at ?? 0, term: c.term, by: GAMES[room.game]?.def.engine ? c.by : "", chosen: c.chosen, asked: c.asked, agreed: [...c.agreed], hands: c.hands, seats: c.seats, told: c.told };
  }

  /** Après un redémarrage. Un plateau porté par un joueur l'est toujours : sa page a continué sans nous, et redonnera sa copie. */
  restored(room: Room, kept: KeptCarry): void {
    const c = this.of(room);
    const now = this.now();
    const { at, ...rest } = kept;
    Object.assign(c, { ...rest, agreed: new Map(kept.agreed), since: now, lent: now });
    if (!kept.by || room.state === null) return void Object.assign(c, { by: "", term: kept.term + 1, ...(room.state === null ? { hands: [], seats: [] } : {}) });
    c.copy = { bytes: deflateSync(toText({ term: c.term, at, state: this.packed(room) } satisfies Saved)), at: now, term: c.term };
    Object.assign(c, { heard: true, rebooted: true });
  }

  /** Un plateau porté par un joueur, tel qu'on l'enregistre : la dernière copie lisible. */
  saved(room: Room): Table | null {
    const c = this.rooms.get(room);
    if (!c?.copy || !this.away(room) || !GAMES[room.game]?.def.engine) return null;
    if (c.read?.bytes !== c.copy.bytes) {
      const back = this.revive(room, c, c.copy.bytes) ?? (c.spare && this.revive(room, c, c.spare.bytes));
      if (back) this.leavers(room, c, back);
      c.read = { bytes: c.copy.bytes, table: back?.table ? { ...back.table, game: back.state } : null, at: back?.at ?? 0 };
    }
    return c.read.table;
  }

  /** Relit une copie venue d'un joueur : tout y est vérifié. */
  private revive(room: Room, c: Carry, bytes: Uint8Array): { state: unknown; table?: Table; at: number } | null {
    try {
      return this.reread(room, c, bytes);
    } catch {
      // Quoi qu'elle contienne, elle ne gêne que sa partie.
      return null;
    }
  }

  private reread(room: Room, c: Carry, bytes: Uint8Array): { state: unknown; table?: Table; at: number } | null {
    const game = GAMES[room.game]!;
    const copy = readCopy(JSON.parse(inflateSync(bytes, { maxOutputLength: MAX_COPY }).toString("utf8")));
    if (!copy) return null;
    const ctx = { rng: this.deps.rng, now: this.now() };
    const { engine } = game.def;
    const table = engine ? readTable(copy.state, c.seats, ctx.now, this.deps.lobby().numbers(room)) : undefined;
    if (table === null) return null;
    const state = game.restore(table ? table.game : copy.state, c.seats, room.settings, ctx);
    if (!state) return null;
    if (!table) return { state, at: copy.at };
    const t = settleTable(engine!, { ...table, game: state }, room.paused, ctx.now);
    return { state: t.game, table: t, at: copy.at };
  }

  /** Une partie finie qui est passée par un joueur : on le dit, et cela reste dans le chat. */
  private announce(room: Room, c: Carry): void {
    if (!c.hands.length || c.told || this.away(room) || room.phase !== "playing" || !this.finished(room)) return;
    c.told = true;
    const names = [...new Set(c.hands)];
    const last = names.pop()!;
    this.deps.lobby().say(room, `Partie hébergée par ${names.length ? `${names.join(", ")} et ${last}` : last} : son résultat vient d'un ordinateur de joueur, le serveur ne l'a pas vérifié.`);
  }

  /** Une page vient de se présenter, peut-être rechargée : ce qu'il lui faut pour se relier, et pour porter si c'est son tour. Celle qui porte déjà n'en fera rien. */
  greet(s: Session): void {
    const room = s.roomCode ? this.deps.lobby().rooms.get(s.roomCode) : undefined;
    const c = room && this.rooms.get(room);
    if (!room || !c || !this.view(room)) return;
    if (c.agreed.get(s.id)) this.invite(s.id);
    if (c.by === s.id) this.entrust(room, c);
  }

  private invite(id: string): void {
    void this.deps.ice().then((servers) => this.deps.send(id, { t: "ice", servers }));
  }

  // --- Ce que les pages envoient -----------------------------------------------------------------------------

  /** Faux : trop de messages, à compter avec les autres. */
  hear(s: Session, msg: Signal | LinksReport): boolean {
    const bucket = this.buckets.get(s) ?? new TokenBucket(80, 15, () => this.now());
    this.buckets.set(s, bucket);
    if (!bucket.take()) return false;
    this.listen(s, msg);
    return true;
  }

  private listen(s: Session, msg: Signal | LinksReport): void {
    const room = s.roomCode ? this.deps.lobby().rooms.get(s.roomCode) : undefined;
    const c = room && this.rooms.get(room);
    if (!room || !c || !this.view(room) || !c.agreed.get(s.id)) return;
    if (msg.t === "signal") {
      // Seulement entre joueurs de la même salle qui ont tous deux dit oui, et sans noyer celui qui reçoit.
      if (msg.to === s.id || !c.agreed.get(msg.to) || !this.here(msg.to) || !c.pairs.of(`${s.id}>${msg.to}`).take()) return;
      const { to, ...rest } = msg;
      return this.deps.send(to, { ...rest, from: s.id });
    }
    c.links.set(s.id, new Map(msg.to.filter(([id]) => id !== s.id && c.agreed.get(id))));
    // Le porteur lui-même : aucune copie n'est lisible chez lui.
    if (msg.term === c.term && s.id === c.by && msg.quiet === 3 && !c.heard) return void (c.failed.add(s.id), this.pass(room, c, `${s.name} n'a pas pu héberger la partie.`));
    if (msg.term === c.term && s.id !== c.by) {
      const was = c.quiet.get(s.id);
      if (was?.level !== msg.quiet) c.quiet.set(s.id, { level: msg.quiet, since: this.now() });
    }
    this.look(room);
  }

  /** Celle du remplaçant n'est-elle pas plus avancée que la nôtre ? À égalité, la nôtre : une pause, par exemple, n'ajoute pas de pas. */
  private stale(c: Carry, copy: { term: number; bytes: Uint8Array }): boolean {
    const read = (term: number, bytes: Uint8Array): Saved | null => {
      try {
        const v = readCopy(JSON.parse(inflateSync(bytes, { maxOutputLength: MAX_COPY }).toString("utf8")));
        return v && { ...v, term };
      } catch {
        return null;
      }
    };
    const [mine, theirs] = [c.copy && read(c.copy.term, c.copy.bytes), read(copy.term, copy.bytes)];
    return !!mine && !!theirs && fresher(mine, theirs) === mine;
  }

  /** Trame binaire : une copie, si elle vient de qui porte. Vrai : elle est traitée, le jeu d'ici n'en saura rien. */
  binary(s: Session, room: Room, data: Uint8Array): boolean {
    const c = this.rooms.get(room);
    if (!c || !this.away(room)) return false;
    const last = c.awaiting?.from === s.id ? c.awaiting : null;
    if (s.id !== c.by && !last) return true;
    const copy = c.parts.add(data);
    if (!copy || copy.term !== (last ? last.term : c.term) || (last && !copy.final)) return true;
    // Le remplaçant n'en avait peut-être qu'une d'il y a longtemps : la nôtre reste.
    if (last?.spare && this.stale(c, copy)) return this.deps.lobby().guard(room, () => this.adopt(room, c)), true;
    // Rien n'a bougé depuis la précédente : un signe de vie, rien à enregistrer.
    if (c.copy && Buffer.compare(c.copy.bytes, copy.bytes) === 0) c.copy.at = this.now();
    else {
      c.spare = c.copy;
      c.copy = { bytes: copy.bytes, at: this.now(), term: copy.term };
      if (GAMES[room.game]?.def.engine) this.deps.lobby().noted();
    }
    // Un silence d'avant son premier signe ne compte pas : il n'avait pas commencé.
    if (!c.heard) for (const q of c.quiet.values()) q.since = this.now();
    c.heard = true;
    c.rebooted = false;
    if (last) this.deps.lobby().guard(room, () => this.adopt(room, c));
    // Finie : son ordinateur est libéré, et le serveur montre le résultat à qui revient.
    else if (copy.over) this.deps.lobby().guard(room, () => this.give(room, c, "", false));
    return true;
  }
}
