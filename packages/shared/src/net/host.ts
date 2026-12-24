import { toward } from "./clock.js";
import { BRAWL, CAREFUL, CREDIT, FREE, GRACE, HISTORY, HOLD, MAX_INPUTS, OLD, RECENT, REWIND, REWIND_MARGIN, SIGN_MS, SLACK, SLOW_EVERY, STALE, TICK_MS } from "./limits.js";
import type { NetRules, Vec } from "./rules.js";
import type { Rows } from "./rows.js";
import { readPacket, writeSnapshot, type Command, type NetEvent } from "./wire.js";

/*
 * Côté serveur. Un joueur joue une commande par tick. Quand elles n'arrivent plus, il reste là, visible et
 * vulnérable ; au retour, il rattrape un retard limité, jusqu'à quatre fois plus vite que la normale, jamais plus que le temps écoulé.
 * Rien de ce qu'il envoie n'est cru sans borne. Ce qu'il dit avoir vu peut mentir, mais dans la limite de `REWIND`.
 */

interface Remote<In> {
  slot: number;
  page: number;
  queue: Command<In>[];
  /** Dernière commande jouée ou écartée, et dernière reçue. */
  done: number;
  heard: number;
  last: In | null;
  /** Temps perdu : ticks passés sans rien jouer, qu'il peut rattraper ; et ticks joués sans lui, qui ne reviendront pas. */
  owed: number;
  rested: number;
  credit: number;
  /** Ticks sans commande, moins les commandes jouées depuis : une seule ne suffit pas à se dire présent. */
  hole: number;
  /** Ticks de silence d'affilée : en cours, puis la dernière fois. */
  mute: number;
  gap: number;
  /** Ticks sans commande, dans la période en cours et dans la précédente. */
  lately: number;
  before: number;
  /** Tick qu'il voyait, et son retard habituel sur nous. */
  view: number;
  usual: number;
  /** Instantanés : le dernier qu'il a confirmé, quand, le dernier envoyé, et de quoi établir les différences. */
  ack: number;
  ackAt: number;
  sentAt: number;
  sent: Map<number, Rows>;
  events: { tick: number; event: NetEvent }[];
}

export class NetHost<W, Me extends Vec, In, T = Vec> {
  tick = 0;
  private readonly remotes = new Map<string, Remote<In>>();
  /** Événements des derniers ticks pour les observateurs, puis traces : `past[tick % longueur][place]`. */
  private watched: Remote<In>["events"] = [];
  private readonly past: (T | null)[][] = Array.from({ length: REWIND + 1 }, () => []);

  constructor(
    private readonly rules: NetRules<W, Me, In, T>,
    readonly world: W,
    ids: readonly string[],
    /** Heure de départ : celle du monde, quand on reprend une partie commencée ailleurs. */
    from = 0,
  ) {
    this.tick = from;
    ids.forEach((id, slot) =>
      this.remotes.set(id, { slot, page: -1, queue: [], done: 0, heard: 0, last: null, owed: 0, rested: 0, credit: CREDIT, hole: 0, mute: 0, gap: 0, lately: 0, before: 0, view: 0, usual: FREE, ack: 0, ackAt: from, sentAt: from, sent: new Map(), events: [] }),
    );
  }

  /** Reçoit un paquet. Faux : illisible, la plateforme sanctionne. */
  input(id: string, data: Uint8Array): boolean {
    const r = this.remotes.get(id);
    const p = readPacket(this.rules.input, data);
    if (!r || !p) return false;
    if (p.page !== r.page) Object.assign(r, { page: p.page, queue: [], done: 0, heard: 0, owed: 0, rested: 0, ack: 0 });
    if (p.ack > r.ack && r.sent.has(p.ack)) (r.ack = p.ack), (r.ackAt = this.tick);
    // Il n'a rien, et il le dit : on lui renvoie tout.
    else if (!p.ack) (r.ack = 0), (r.ackAt = this.tick);
    for (const c of p.commands) {
      if (c.seq <= r.heard) continue;
      // Première commande d'une page : son numéro devient le point de départ. L'attente d'avant n'est pas un retard.
      if (!r.heard) (r.done = c.seq - 1), (r.rested = 0);
      r.heard = c.seq;
      r.queue.push(c);
    }
    if (r.queue.length > 2 * MAX_INPUTS) r.queue.splice(0, r.queue.length - 2 * MAX_INPUTS);
    return true;
  }

  step(): void {
    this.tick++;
    for (const r of this.remotes.values()) this.feed(r);
    this.rules.advance(this.world);
    const now = this.past[this.tick % this.past.length]!;
    now.fill(null);
    for (const r of this.remotes.values()) {
      now[r.slot] = this.rules.trace?.(this.world, r.slot) ?? null;
      for (const event of this.rules.events?.(this.world, r.slot) ?? []) r.events.push({ tick: this.tick, event });
      // Un décor sonore passé ne se rejoue pas ; un fait (touché, volé) se dit encore quelques secondes après.
      if (r.events.length) r.events = r.events.filter((e) => e.tick >= this.tick - (e.event.soon ? OLD : 2 * STALE)).slice(-200);
    }
    this.watched = this.watched.filter((e) => e.tick > this.tick - this.rules.every);
    for (const event of this.rules.events?.(this.world, -1) ?? []) this.watched.push({ tick: this.tick, event });
  }

  private feed(r: Remote<In>): void {
    const { steps: pace, refill, backlog, trim } = this.rules.brawl ? BRAWL : CAREFUL;
    r.credit = Math.min(CREDIT, r.credit + CREDIT / refill);
    // Un temps perdu ne se rattrape que s'il est récent : il ne se garde pas pour le bon moment, et un trajet plus long devient normal.
    if (this.tick % RECENT === 0) (r.before = r.lately), (r.lately = 0);
    r.owed = Math.min(r.owed, r.lately + r.before);
    r.rested = Math.min(r.rested, r.lately + r.before);
    if (!r.queue.length) {
      r.lately++;
      r.mute++;
      r.hole = Math.min(HOLD + 1, r.hole + 1);
      // Il attend, immobile ; trop longtemps, il lâche ses touches et le monde agit de nouveau sur lui. Ce tick-là est
      // joué : il ne se rattrapera pas, sinon on irait plus vite que le temps.
      if (r.hole <= HOLD && r.heard) r.owed = Math.min(CREDIT, r.owed + 1);
      else {
        r.rested++;
        this.rules.play(this.world, r.slot, this.rules.input.rest(r.last), { seq: r.done, late: 0, view: this.tick - 1, seen: () => null });
      }
      return;
    }
    if (r.mute) (r.gap = r.mute), (r.mute = 0);
    // Deux pas et demi : deux, puis trois.
    const steps = Math.floor(pace * (this.tick + 1)) - Math.floor(pace * this.tick);
    for (let k = 0; k < steps && r.queue.length; k++) {
      if (k > 0) {
        if (r.queue.length <= SLACK || r.owed < 1) break;
        const free = r.owed <= FREE;
        if (!free && r.credit < 1) break;
        if (!free) r.credit--;
        r.owed--;
      }
      r.hole = Math.max(0, r.hole - 1);
      this.play(r, r.queue.shift()!);
    }
    // Plus de commandes que de temps perdu : les plus vieilles sont écartées. Sans cela, on irait plus vite que le temps. De même au-delà d'une demi-seconde d'arriéré.
    const keep = SLACK + 1 + Math.min(r.owed, backlog, Math.max(FREE, r.credit));
    let over = r.queue.length - keep;
    // Après un simple paquet perdu, un seul geste à la fois : le joueur ralentit un instant, au lieu d'être ramené d'un mètre en arrière.
    // Un geste qui ne le déplace pas part tout de suite : le garder ne ferait que retarder « je me baisse ».
    const gentle = trim > 0 && r.gap <= GRACE && r.queue.length <= SLACK + 1 + backlog;
    for (let moved = false; over > 0; over--) {
      if (gentle && !this.rules.input.still?.(r.queue[0]!.input)) {
        if (moved || this.tick % trim) break;
        moved = true;
      }
      const lost = r.queue.shift()!;
      this.skip(r, lost);
      const next = r.queue[0];
      if (next && this.rules.input.carry) next.input = this.rules.input.carry(lost.input, next.input);
      r.owed = Math.max(0, r.owed - 1);
    }
  }

  /** Avance son compteur. Les numéros sautés sont des ticks où il s'est arrêté : ce retard-là n'existe plus. */
  private skip(r: Remote<In>, c: Command<In>): void {
    const gap = c.seq - r.done - 1;
    r.owed = Math.max(0, r.owed - Math.max(0, gap - r.rested));
    r.rested = Math.max(0, r.rested - gap);
    r.done = c.seq;
  }

  private play(r: Remote<In>, c: Command<In>): void {
    this.skip(r, c);
    const late = r.owed + r.rested;
    // Ce qu'il voyait ne recule jamais : on ne juge pas deux fois le même instant.
    r.view = Math.max(r.view, Math.min(this.tick - 1, c.view));
    const back = this.tick - r.view;
    if (late < GRACE) r.usual = toward(r.usual, Math.min(back, REWIND), 0.2);
    const at = this.tick - Math.round(Math.min(back, r.usual + REWIND_MARGIN + (this.rules.shelters ? late : 0), REWIND));
    r.last = c.input;
    this.rules.play(this.world, r.slot, late > GRACE ? this.rules.input.harmless(c.input) : c.input, { seq: c.seq, late, view: at, seen: (o) => this.past[at % this.past.length]![o] ?? null });
  }

  /** L'instantané de ce tick pour ce joueur, ou null. Un inconnu est un observateur. */
  snapshotFor(id: string): Uint8Array | null {
    if (this.tick % this.rules.every) return null;
    const r = this.remotes.get(id);
    const rows = this.rules.rows(this.world, r?.slot ?? -1);
    // Il ne confirme plus rien : inutile d'empiler ce qu'il recevra d'un coup.
    if (r && this.tick - r.ackAt > GRACE && this.tick - r.sentAt < SLOW_EVERY) return null;
    // Un joueur muet ne se dit qu'à qui le voit.
    let quiet = 0;
    const mute = [...this.remotes.values()].filter((o) => o.hole * TICK_MS > SIGN_MS);
    if (mute.length) for (const m of this.rules.movers(rows)) if (mute.some((o) => o.slot === m.id)) quiet |= 1 << m.id;
    if (!r) return writeSnapshot({ tick: this.tick, done: 0, quiet, rows, events: this.watched }, null);
    const base = r.sent.get(r.ack);
    r.sentAt = this.tick;
    r.sent.set(this.tick, rows);
    for (const t of r.sent.keys()) if (r.sent.size > HISTORY && t !== r.ack) r.sent.delete(t);
    return writeSnapshot({ tick: this.tick, done: r.done, quiet, rows, events: r.events.splice(0) }, base ? { tick: r.ack, rows: base } : null);
  }

  /** Retard de ce joueur, en ticks : sa prochaine commande est celle d'il y a tant. */
  late(id: string): number {
    const r = this.remotes.get(id);
    return r ? r.owed + r.rested : 0;
  }

  leave(id: string): void {
    this.remotes.delete(id);
  }
}
