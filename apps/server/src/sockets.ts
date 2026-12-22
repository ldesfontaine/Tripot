import type { Socket } from "node:net";
import { networkOf } from "./net.js";

/*
 * Prises réseau. Le nombre total est borné ; sans autre règle, un seul appareil pourrait toutes les tenir
 * ouvertes sans rien dire et fermer le site. Ici, quand la place manque, c'est la source la plus gourmande
 * qui en perd : d'abord ses prises muettes ou au repos, les plus anciennes en premier. Une prise qui n'a
 * envoyé aucune demande complète au bout de dix secondes est fermée.
 *
 * Un proxy déclaré parle pour tout le monde : sa part n'est pas limitée, c'est à lui de compter ses clients.
 */

const MUTE_MS = 10_000;

type State = "mute" | "busy" | "idle" | "ws";
interface Plug {
  key: string;
  socket: Socket;
  source: string;
  state: State;
  since: number;
}

export interface SocketLimits {
  total: number;
  /**
   * Part d'une adresse, large : plusieurs joueurs peuvent la partager (sept prises par navigateur), et une prise
   * chassée par un acharné de la même adresse doit avoir eu le temps d'envoyer sa demande.
   */
  perSource: number;
}

export class SocketGuard {
  private readonly plugs = new Map<string, Plug>();
  private readonly bySource = new Map<string, Set<Plug>>();

  constructor(
    private readonly limits: SocketLimits,
    /** Vrai pour un proxy déclaré. */
    private readonly exempt: (ip: string | undefined) => boolean,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** Le serveur HTTPS donne une autre prise que celle du réseau : l'adresse et le port les relient. */
  private static key(s: Socket): string {
    return `${s.remoteAddress} ${s.remotePort}`;
  }

  get size(): number {
    return this.plugs.size;
  }

  /** Nouvelle prise. Peut en fermer une autre pour lui faire de la place, ou la refuser. */
  add(socket: Socket): void {
    // Déjà repartie : plus d'adresse, rien à compter.
    if (socket.remoteAddress === undefined) return void socket.destroy();
    const free = this.exempt(socket.remoteAddress);
    const source = networkOf(socket.remoteAddress);
    const mine = this.bySource.get(source) ?? new Set<Plug>();
    if (!free && mine.size >= this.limits.perSource && !this.evict(mine)) return void socket.destroy();
    if (this.plugs.size >= this.limits.total && !this.evict(this.greediest())) return void socket.destroy();
    const plug: Plug = { key: SocketGuard.key(socket), socket, source, state: "mute", since: this.now() };
    this.plugs.set(plug.key, plug);
    // Relu : la place faite plus haut a pu vider, donc effacer, la liste de cette adresse.
    const list = this.bySource.get(source) ?? new Set<Plug>();
    list.add(plug);
    this.bySource.set(source, list);
    socket.once("close", () => this.forget(plug));
  }

  mark(socket: Socket, state: State): void {
    const p = this.plugs.get(SocketGuard.key(socket));
    if (!p || p.state === "ws") return;
    p.state = state;
    p.since = this.now();
  }

  private forget(p: Plug): void {
    if (this.plugs.get(p.key) === p) this.plugs.delete(p.key);
    const list = this.bySource.get(p.source);
    list?.delete(p);
    if (list?.size === 0) this.bySource.delete(p.source);
  }

  private cut(p: Plug): void {
    this.forget(p);
    p.socket.destroy();
  }

  private greediest(): Set<Plug> {
    let most = new Set<Plug>();
    for (const list of this.bySource.values()) if (list.size > most.size) most = list;
    return most;
  }

  /** Ferme la prise la moins utile de cette source ; jamais un WebSocket, ils ont leurs propres limites. */
  private evict(list: Set<Plug>): boolean {
    const oldest = (states: State[]) => [...list].filter((p) => states.includes(p.state)).sort((a, b) => a.since - b.since)[0];
    const victim = oldest(["mute", "idle"]) ?? oldest(["busy"]);
    if (victim) this.cut(victim);
    return !!victim;
  }

  /** Ferme les prises muettes depuis trop longtemps. */
  sweep(): void {
    const limit = this.now() - MUTE_MS;
    for (const p of [...this.plugs.values()]) if (p.state === "mute" && p.since < limit) this.cut(p);
  }
}
