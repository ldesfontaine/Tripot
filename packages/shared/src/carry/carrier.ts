import { TICK_MS } from "../net/limits.js";
import type { GamePlayer, RealtimeEngine } from "../games/types.js";
import { TokenBucket } from "./bucket.js";
import { Frame, MAX_VIEW, framed } from "./frames.js";
import { FixedStep } from "./pace.js";
import { toText } from "./pack.js";
import type { Carriable, Copy } from "./types.js";

declare const performance: { now(): number };
declare const TextEncoder: new () => { encode(s: string): Uint8Array };

/*
 * La partie chez celui qui la porte. Ni page, ni réseau, ni horloge propre : l'ouvrier du navigateur la fait avancer et
 * transporte les octets. Il traite les autres joueurs comme le serveur le fait : même lecture, même débit.
 */

/** Paquets d'un joueur : comme au serveur, ce qu'il faut pour absorber l'avalanche d'un gel. */
const BURST = 240;
const PER_SECOND = 150;
/** Un paquet de gestes ne dépasse jamais ça. */
const MAX_INPUT = 4096;
/** Une copie au remplaçant, et au serveur, tous les tant (ms). */
const COPY_NEXT = 250;
const COPY_SERVER = 1000;
/** Sans rien d'autre à dire, un signe de vie (ms). */
const BEAT = 200;

export interface CarrierOut {
  /** Vers un joueur, moi compris. */
  send(to: string, frame: Uint8Array<ArrayBuffer>): void;
  /** C'est l'heure d'une copie, pour le remplaçant ou pour le serveur ; `make` la fait, si elle a un destinataire. */
  copy(to: "next" | "server", make: () => Copy): void;
}

export class Carrier {
  private readonly loop: FixedStep;
  private readonly here = new Map<string, { bucket: TokenBucket; at: number }>();
  private paused = false;
  private stopped = false;
  private nextAt = 0;
  private serverAt = 0;
  private views = 1;
  private steps = 0;

  constructor(
    private readonly game: Carriable,
    private readonly seats: readonly GamePlayer[],
    private readonly state: unknown,
    private readonly out: CarrierOut,
    private readonly term = 0,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.loop = new FixedStep(TICK_MS, now);
  }

  private get engine(): RealtimeEngine<unknown> {
    return this.game.def.realtime as RealtimeEngine<unknown>;
  }

  /** Son canal est ouvert : il reçoit la partie telle qu'elle est. */
  join(id: string): void {
    if (!this.seats.some((p) => p.id === id)) return;
    this.here.set(id, { bucket: new TokenBucket(BURST, PER_SECOND, this.now), at: -Infinity });
    this.show(id);
  }

  leave(id: string): void {
    this.here.delete(id);
  }

  /** Il a quitté la partie pour de bon : la salle le dit. */
  forfeit(id: string): void {
    this.leave(id);
    this.engine.forfeit?.(this.state, id);
    for (const p of this.here.keys()) this.show(p);
  }

  /** Ses gestes. Illisibles ou trop nombreux : jetés, la partie n'en sait rien. */
  receive(id: string, bytes: Uint8Array): void {
    const p = this.here.get(id);
    if (!p || this.paused || this.stopped || bytes.length > MAX_INPUT || !p.bucket.take()) return;
    this.engine.input(this.state, id, bytes);
  }

  pause(on: boolean): void {
    this.paused = on;
    // Le temps de la pause ne se rattrape pas.
    if (!on) this.loop.run(() => {});
  }

  /** Avance jusqu'à maintenant ; rend le temps avant le prochain pas (ms). */
  run(): number {
    if (this.stopped) return BEAT;
    if (!this.paused) this.loop.run(() => this.step());
    const now = this.now();
    for (const [id, p] of this.here) if (now - p.at >= BEAT) this.send(id, framed(Frame.Beat));
    // En pause rien ne bouge, mais les copies disent au serveur que je suis là.
    if (now >= this.nextAt) (this.nextAt = now + (this.paused ? COPY_SERVER : COPY_NEXT)), this.out.copy("next", () => this.saved());
    if (now >= this.serverAt) (this.serverAt = now + COPY_SERVER), this.out.copy("server", () => this.saved());
    return this.paused ? BEAT / 2 : Math.max(1, this.loop.wait);
  }

  private step(): void {
    const rt = this.engine;
    if (rt.isOver(this.state)) return;
    this.steps++;
    const { viewChanged } = rt.step(this.state);
    for (const id of this.here.keys()) {
      const image = rt.snapshotFor(this.state, id);
      if (image) this.send(id, framed(Frame.Image, image));
      if (viewChanged) this.show(id);
    }
  }

  private send(id: string, frame: Uint8Array<ArrayBuffer>): void {
    const p = this.here.get(id);
    if (!p) return;
    p.at = this.now();
    this.out.send(id, frame);
  }

  private show(id: string): void {
    const view = this.engine.view(this.state, id);
    const text = toText({ seq: this.views++, state: this.game.slim?.(view) ?? view, events: [] });
    if (text.length <= MAX_VIEW) this.send(id, framed(Frame.View, new TextEncoder().encode(text)));
  }

  get over(): boolean {
    return this.engine.isOver(this.state);
  }

  /** Je ne porte plus : la partie s'arrête là, et c'est cet état qui voyage. */
  stop(): Copy {
    this.stopped = true;
    return this.saved();
  }

  /** Pas joués depuis que je porte. */
  get played(): number {
    return this.steps;
  }

  private saved(): Copy {
    return { term: this.term, at: this.steps, state: this.game.save(this.state) };
  }
}
