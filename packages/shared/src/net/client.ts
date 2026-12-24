import { Clock, toward } from "./clock.js";
import { DOUBT_MS, FREE, GLIDE, GRACE, HISTORY, LOST_MS, MAX_INPUTS, OLD, PROBE, RUSH, SIGN_MS, SLOW_EVERY, STALE, TICK_MS } from "./limits.js";
import type { Mover, NetRules, Vec } from "./rules.js";
import type { Rows } from "./rows.js";
import { readSnapshot, writePacket, type Command, type NetEvent, type Snapshot } from "./wire.js";

/*
 * Côté joueur. Mon personnage répond tout de suite ; à chaque réponse du serveur, on repart de sa vérité et on rejoue
 * ce qu'il n'a pas encore joué. Les autres sont montrés un peu dans le passé. Tout écart se fond, rien ne saute.
 * Sans réponse pendant une demi-seconde de plus que mon trajet, gigue comprise, je m'arrête : le serveur n'accepterait pas la suite.
 */

export type Health = "bon" | "retard" | "coupé";
/** `vis` : 1 présent, 0,5 sans nouvelles de lui, 0 invisible (il vient de réapparaître ailleurs). */
export type Shown = Mover & { vis: number };
export interface Image<Me> {
  me: Me | null;
  movers: Shown[];
  rows: Rows;
  /** Tick montré pour les autres, et de quoi dessiner le reste : les deux tables qui l'entourent. */
  tick: number;
  from: Rows;
  to: Rows;
  between: number;
  events: NetEvent[];
  health: Health;
  /** Faux dès que les réponses tardent : lancer le geste, mais attendre le serveur pour montrer son effet. */
  sure: boolean;
}

const AXES = ["x", "y", "z"] as const;
const still = (): Vec => ({ x: 0, y: 0, z: 0 });

/** Écart entre ce qu'on montrait et la vérité : gardé à part, puis fondu sans dépasser la course. */
class Drift {
  readonly by = still();
  constructor(private readonly pace: number) {}

  add(from: Vec, to: Vec): void {
    for (const k of AXES) this.by[k] += from[k] - to[k];
  }
  get size(): number {
    return Math.hypot(this.by.x, this.by.y, this.by.z);
  }
  clear(): void {
    Object.assign(this.by, still());
  }
  /** En 0,3 s pour un petit écart ; pour un grand, deux fois la course de plus par tick, ou deux fois sa vitesse s'il vole. */
  fade(dt: number, speed: number): void {
    const size = this.size;
    if (!size) return;
    const step = Math.min(size * (1 - Math.exp(-dt / 6)), 2 * Math.max(this.pace, speed) * dt);
    const keep = size < this.pace / 100 ? 0 : 1 - step / size;
    for (const k of AXES) this.by[k] *= keep;
  }
}

/** Événements gardés tant que personne ne les montre. */
const MAX_WAITING = 128;

export class NetClient<W, Me extends Vec, In, T = Vec> {
  private readonly clock: Clock;
  /** Instantanés reçus, du plus vieux au plus récent. */
  private readonly past: Snapshot[] = [];
  /** Plus vieille table que l'écran a le droit de montrer. */
  private since = 0;
  private seq = 0;
  /** Heure du tick zéro. */
  private origin = 0;
  private pending: Command<In>[] = [];
  /** Geste fait pendant l'arrêt et pas encore envoyé : son appui unique attend le suivant. */
  private carried: In | null = null;
  /** Commandes sans réponse en temps normal : mon trajet. */
  private lead = 0;
  private newsAt = 0;
  private firstAt = 0;
  private sentAt = 0;
  /** Dernière commande partie. */
  private sentTo = 0;
  /** Dernier instantané illisible : il m'en faut un complet. */
  private lost = false;
  private me: Me | null = null;
  private warp = 0;
  /** Une vérité plus récente attend d'être rejouée. */
  private unsettled = false;
  /** Dernier pas de mon personnage, pour l'image entre deux ticks. */
  private stride = still();
  private stepAt = 0;
  private readonly mine: Drift;
  private readonly others = new Map<number, { drift: Drift; warp: number; vis: number; at: Vec | null }>();
  private waiting: { tick: number; event: NetEvent }[] = [];
  private drawnAt = 0;

  constructor(
    private readonly rules: NetRules<W, Me, In, T>,
    /** Ma place ; -1 : observateur. */
    readonly slot: number,
    private readonly page = Math.floor(Math.random() * 2 ** 32),
  ) {
    this.clock = new Clock(rules.every);
    this.mine = new Drift(rules.pace);
  }

  private get latest(): Snapshot | undefined {
    return this.past[this.past.length - 1];
  }

  /** Faux : illisible ou périmé. */
  receive(data: Uint8Array, now: number): boolean {
    const s = readSnapshot(data, (tick) => this.past.find((p) => p.tick === tick)?.rows);
    const last = this.latest;
    // Illisible : le prochain paquet dira que je n'ai rien, et le serveur renverra tout.
    if (!s || this.rules.sane?.(s, now) === false) return !(this.lost = true);
    if (last && s.tick <= last.tick) return false;
    this.lost = false;
    this.rebase(now, () => {
      this.past.push(s);
      if (this.past.length > HISTORY) this.past.shift();
      this.clock.arrived(s.tick, now);
    });
    for (const e of s.events) if (this.clock.server(now) - e.tick < (e.event.soon ? OLD : 2 * STALE)) this.waiting.push(e);
    // Onglet caché : personne ne les montre.
    if (this.waiting.length > MAX_WAITING) this.waiting.splice(0, this.waiting.length - MAX_WAITING);
    const before = this.pending.length;
    this.pending = this.pending.filter((c) => c.seq > s.done);
    // La première seconde le mesure, la suite le suit.
    if (!last) this.firstAt = now;
    if (now - this.firstAt < 1000) this.lead = Math.min(this.pending.length, GRACE);
    else if (now - this.newsAt < DOUBT_MS) this.lead = toward(this.lead, Math.min(this.pending.length, GRACE), 0.25);
    if (!last || this.pending.length < before || !this.pending.length) this.newsAt = now;
    // Au retour d'un pic, beaucoup d'instantanés d'un coup : on ne rejoue mes pas qu'une fois, sur le dernier.
    this.unsettled = true;
    return true;
  }

  /** Repart de la vérité du serveur et rejoue ce qu'il n'a pas encore joué. Se fait tout seul avant le prochain tick ou la prochaine image. */
  settle(now: number): void {
    const s = this.latest;
    if (!this.unsettled || !s) return;
    this.unsettled = false;
    if (this.slot < 0) return;
    const me = this.rules.me(s.rows, this.slot);
    this.rules.replay?.(s.rows, s.tick, s.done);
    const own = this.rules.movers(s.rows).find((m) => m.id === this.slot);
    const before = this.ahead(now);
    // Tout est déjà joué là-bas (trajet très court) : il garde son élan, sinon la course avancerait par à-coups.
    if (this.pending.length) this.stride = still();
    for (const c of this.pending) this.walk(me, c, s.rows, false);
    this.rules.replayed?.();
    const was = this.me;
    this.me = me;
    if (was && before && own?.warp === this.warp) {
      this.mine.add(before, this.ahead(now)!);
      this.corrections.push(Math.hypot(was.x - me.x, was.y - me.y, was.z - me.z));
      if (this.corrections.length > 400) this.corrections.shift();
    } else this.mine.clear();
    if (this.mine.size > 60 * this.rules.pace) this.mine.clear();
    this.warp = own?.warp ?? 0;
  }

  private walk(me: Me, c: Command<In>, rows: Rows, live: boolean): void {
    const from = { x: me.x, y: me.y, z: me.z };
    this.rules.predict(me, c.input, rows, { seq: c.seq, view: c.view, live });
    for (const k of AXES) this.stride[k] = me[k] - from[k];
  }

  /** À chaque tick. null : rien à envoyer. `due` : l'instant exact de ce tick, s'il est joué un peu tard. */
  tick(input: In, now: number, due = now): Uint8Array | null {
    if (this.slot < 0) return null;
    this.settle(now);
    if (!this.me) return this.packet([], now, SLOW_EVERY);
    // Onglet gelé, machine lente : les ticks manqués sont sautés, comme quand je m'arrête. Le serveur n'attend pas la suite.
    this.origin ||= now;
    if (this.carried) (input = this.rules.input.carry!(this.carried, input)), (this.carried = null);
    this.seq = Math.max(this.seq + 1, Math.floor((now - this.origin) / TICK_MS) - GRACE / 3);
    const command = { seq: this.seq, view: Math.max(0, Math.round(this.clock.view(now))), input };
    // Trop de gestes sans réponse : je m'arrête. Le numéro avance quand même, le serveur saura que ce tick est perdu.
    if (this.pending.length >= this.lead + GRACE + FREE) {
      this.stride = still();
      // Il dit quand même où il voudrait aller : le serveur lui rend la main dès que la route est libre, sans un aller-retour.
      const bytes = this.packet([...this.pending, { ...command, input: this.rules.input.harmless(input) }], now, PROBE);
      if (!bytes && this.rules.input.carry) this.carried = input;
      return bytes;
    }
    this.pending.push(command);
    this.walk(this.me, command, this.latest!.rows, true);
    this.stepAt = due;
    // Réponses en retard : on groupe, en renvoyant tout ; une connexion rouverte n'aura rien perdu.
    return now - this.newsAt > SLOW_EVERY * TICK_MS ? this.packet(this.pending, now, SLOW_EVERY / 3) : this.packet(this.pending.filter((c) => c.seq > this.sentTo), now, 0);
  }

  private packet(commands: Command<In>[], now: number, every: number): Uint8Array | null {
    if (now - this.sentAt < every * TICK_MS - 1) return null;
    this.sentAt = now;
    this.sentTo = commands.at(-1)?.seq ?? this.sentTo;
    return writePacket(this.rules.input, { page: this.page, ack: this.lost ? 0 : (this.latest?.tick ?? 0), commands: commands.slice(-MAX_INPUTS) });
  }

  /**
   * L'image à dessiner. `ahead` : ma place par rapport à mon dernier tick, de -1 (le tick d'avant) à 1 ; sans rien dire, ce
   * que l'horloge indique. Un jeu dont la caméra suit le personnage donne une valeur négative : il ne traverse jamais un mur.
   */
  image(now: number, ahead?: number): Image<Me> | null {
    this.settle(now);
    const latest = this.latest;
    if (!latest) return null;
    // L'heure d'une image, dans un navigateur, peut être un rien plus vieille que celle du dernier appel.
    const dt = this.drawnAt ? Math.max(0, Math.min(6, (now - this.drawnAt) / TICK_MS)) : 0;
    this.drawnAt = Math.max(this.drawnAt, now);
    const tick = this.clock.view(now);
    const movers = this.places(tick).map((m): Shown => {
      const o = this.others.get(m.id) ?? { drift: new Drift(this.rules.pace), warp: m.warp, vis: 1, at: null };
      this.others.set(m.id, o);
      if (o.warp !== m.warp || o.drift.size > (this.rules.glide ?? 60 * this.rules.pace)) {
        // Il a le droit de sauter, ou il est trop loin pour glisser : il disparaît ici et reparaît là.
        o.warp = m.warp;
        o.drift.clear();
        o.vis = 0;
        o.at = null;
      }
      o.drift.fade(dt, Math.hypot(m.vx, m.vy, m.vz));
      const quiet = tick - latest.tick >= 2 * GLIDE || (m.id < 32 && (latest.quiet >> m.id) & 1);
      const want = quiet ? 0.5 : 1;
      o.vis += Math.max(-dt / 10, Math.min(dt / 10, want - o.vis));
      const { by } = o.drift;
      if (o.at) {
        // Il rattrape un retard : il court vite, il ne saute pas. Le reste passe dans l'écart à fondre.
        const [x, y, z] = [m.x + by.x - o.at.x, m.y + by.y - o.at.y, m.z + by.z - o.at.z];
        const max = Math.max(RUSH * this.rules.pace, 1.4 * Math.hypot(m.vx, m.vy, m.vz)) * dt;
        const over = 1 - max / Math.hypot(x, y, z);
        if (over > 0) (by.x -= x * over), (by.y -= y * over), (by.z -= z * over);
      }
      o.at = { x: m.x + by.x, y: m.y + by.y, z: m.z + by.z };
      return { ...m, ...o.at, vis: o.vis };
    });
    // Sorti de ma vue : à son retour, il part d'où il est.
    for (const [id, o] of this.others) if (o.at && !movers.some((m) => m.id === id)) (o.at = null), o.drift.clear();
    // Projectiles disparus : leurs numéros ne reviendront pas.
    if (this.others.size > 2 * movers.length + 16) for (const id of this.others.keys()) if (!movers.some((m) => m.id === id)) this.others.delete(id);
    this.mine.fade(dt, Math.hypot(this.stride.x, this.stride.y, this.stride.z));
    const quiet = now - this.newsAt;
    const events: NetEvent[] = [];
    this.waiting = this.waiting.filter((e) => {
      if (!e.event.soon && e.tick > tick) return true;
      // Arrivé bien après son heure : l'état final suffit.
      if (tick - e.tick < (e.event.soon ? OLD : STALE)) events.push(e.event);
      return false;
    });
    const { from, to, between } = this.around(tick);
    return { me: this.self(now, ahead), movers, rows: latest.rows, tick, from, to, between, events, health: quiet < SIGN_MS ? "bon" : quiet < LOST_MS ? "retard" : "coupé", sure: quiet < DOUBT_MS };
  }

  /** Mon personnage entre deux ticks : son dernier pas, prolongé d'autant. */
  private ahead(now: number, given?: number): Vec | null {
    if (!this.me) return null;
    const long = Math.hypot(this.stride.x, this.stride.y, this.stride.z) > 4 * this.rules.pace;
    const k = long ? 0 : (given ?? Math.max(0, Math.min(1, (now - this.stepAt) / TICK_MS)));
    return { x: this.me.x + this.stride.x * k, y: this.me.y + this.stride.y * k, z: this.me.z + this.stride.z * k };
  }
  private self(now: number, given?: number): Me | null {
    const at = this.ahead(now, given);
    const { by } = this.mine;
    return at && { ...this.me!, x: at.x + by.x, y: at.y + by.y, z: at.z + by.z };
  }

  /** Change ce qu'on sait des autres sans que l'image saute : l'écart passe dans leur dérive. */
  private rebase(now: number, change: () => void): void {
    const before = this.latest ? new Map(this.places(this.clock.view(now)).map((m) => [m.id, m])) : null;
    change();
    if (!before) return;
    for (const m of this.places(this.clock.view(now))) {
      const was = before.get(m.id);
      if (was && was.warp === m.warp) this.others.get(m.id)?.drift.add(was, m);
    }
  }

  /** Autre manche, autre lieu : l'écran ne montre plus rien d'avant la dernière table reçue. Les anciennes servent encore à lire les différences. */
  turn(): void {
    this.since = this.lastTick;
  }
  /** Tables reçues dont l'heure n'est pas encore venue à l'écran, jusqu'à `within` ticks plus tard. */
  coming(tick: number, within: number): { tick: number; rows: Rows }[] {
    return this.past.filter((s) => s.tick > tick && s.tick - tick <= within);
  }
  /** Les deux tables qui entourent ce tick, et où il tombe entre elles. */
  around(tick: number): { from: Rows; to: Rows; between: number } {
    const [a, b] = this.pair(tick);
    return { from: a.rows, to: (b ?? a).rows, between: b ? Math.max(0, Math.min(1, (tick - a.tick) / (b.tick - a.tick))) : 0 };
  }
  private pair(tick: number): [Snapshot, Snapshot | undefined] {
    let k = this.past.length - 1;
    while (k > 0 && this.past[k]!.tick > tick && this.past[k - 1]!.tick >= this.since) k--;
    return [this.past[k]!, this.past[k + 1]];
  }

  /** Tout ce qui bouge, à ce tick : entre deux instantanés, ou un court instant sur sa lancée après le dernier. */
  private places(tick: number): Mover[] {
    const [a, b] = this.pair(tick);
    const from = this.rules.movers(a.rows);
    if (!b) {
      const t = Math.max(0, Math.min(2 * GLIDE, tick - a.tick));
      // Franchement jusqu'à GLIDE, puis de moins en moins vite jusqu'à l'arrêt.
      const over = Math.max(0, t - GLIDE);
      const run = t - (over * over) / (2 * GLIDE);
      return from.map((m) => ({ ...m, x: m.x + m.vx * run, y: m.y + m.vy * run, z: m.z + m.vz * run }));
    }
    const t = Math.max(0, Math.min(1, (tick - a.tick) / (b.tick - a.tick)));
    const to = new Map(this.rules.movers(b.rows).map((m) => [m.id, m]));
    // Nouveau venu : il apparaît avec l'instantané qui le montre.
    const out = from.filter((m) => to.has(m.id) || t < 1);
    return out.map((m) => {
      const n = to.get(m.id);
      if (!n) return m;
      const hop = Math.hypot(n.x - m.x, n.y - m.y, n.z - m.z);
      const leap = hop > (this.rules.leap ?? Infinity) && hop > 2 * Math.hypot(m.vx, m.vy, m.vz) * (b.tick - a.tick);
      if (n.warp !== m.warp || leap) return t < 1 ? m : n;
      return { ...(t < 0.5 ? m : n), x: m.x + (n.x - m.x) * t, y: m.y + (n.y - m.y) * t, z: m.z + (n.z - m.z) * t };
    });
  }

  /** La partie reprend après une pause. */
  resume(now: number): void {
    this.clock.restart();
    // Le silence de la pause n'est pas un retard : inutile de renvoyer mes gestes d'avant.
    this.newsAt = now;
  }

  /** Tick du serveur en ce moment : pour les comptes à rebours. */
  serverTick(now: number): number {
    return this.clock.server(now);
  }
  /** Mon personnage tel qu'il est prédit, sans les retouches de l'image. */
  get predicted(): Me | null {
    return this.me;
  }
  /** Dernière table reçue, et son tick. */
  get rows(): Rows | null {
    return this.latest?.rows ?? null;
  }
  get lastTick(): number {
    return this.latest?.tick ?? 0;
  }
  /** Ma dernière commande. */
  get lastSeq(): number {
    return this.seq;
  }
  /** Dernière commande que le serveur dit avoir jouée. */
  get lastDone(): number {
    return this.latest?.done ?? 0;
  }
  /** Commandes en route, en temps normal, et en ce moment. */
  get trip(): number {
    return this.lead;
  }
  get waitingCount(): number {
    return this.pending.length;
  }
  /** Retard d'affichage des autres, en ticks. */
  get behind(): number {
    return this.clock.behind;
  }
  /** Tailles des dernières corrections de mon personnage : pour les mesures. */
  readonly corrections: number[] = [];
}
