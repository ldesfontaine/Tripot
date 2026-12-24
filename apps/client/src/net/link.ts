/*
 * Santé du lien, la même pour tous les jeux. Un lien muet se voit de deux façons : plus rien n'arrive alors qu'on
 * attend quelque chose, ou un envoi reste sans réponse bien après le trajet habituel. Aucun trafic attendu, aucune alerte.
 */

export type Health = "bon" | "retard" | "coupé";

/** Sans nouvelles : un petit signe, puis un message (ms). */
export const SIGN_MS = 400;
export const LOST_MS = 1000;
/** Une sonde toutes les 250 ms en pleine partie temps réel : il arrive alors toujours quelque chose avant le signe. */
export const PROBE_FAST_MS = 250;
/** Trajet supposé tant qu'aucun n'est mesuré. */
const FIRST_TRIP = 500;

export class Link {
  private heardAt: number;
  /** Envois sans réponse : la clé, et l'heure du départ. */
  private readonly open = new Map<string, number>();
  private readonly trips: number[] = [];

  constructor(
    now: number,
    /** En partie temps réel, le silence seul suffit à inquiéter. */
    private readonly busy: () => boolean,
  ) {
    this.heardAt = now;
  }

  sent(key: string, now: number): void {
    if (!this.open.has(key)) this.open.set(key, now);
  }

  /** N'importe quel message est arrivé. */
  heard(now: number): void {
    this.heardAt = now;
  }

  /** La réponse à cet envoi est arrivée ; rend la durée de l'aller-retour. */
  answered(key: string, now: number): number | null {
    const at = this.open.get(key);
    if (at === undefined) return null;
    this.open.delete(key);
    this.trips.push(now - at);
    if (this.trips.length > 8) this.trips.shift();
    return now - at;
  }

  /** Connexion neuve : ce qui attendait repartira avec elle. */
  reset(now: number): void {
    this.heardAt = now;
    this.open.clear();
  }

  /** Temps passé sans la réponse ou les nouvelles attendues (ms). */
  quiet(now: number): number {
    // Le plus court des derniers trajets : celui d'un pic ne doit pas cacher le suivant.
    const trip = this.trips.length ? Math.min(...this.trips) : FIRST_TRIP;
    const first = Math.min(now, ...this.open.values());
    return Math.max(0, now - first - trip, this.busy() ? now - this.heardAt : 0);
  }

  health(now: number): Health {
    const quiet = this.quiet(now);
    return quiet < SIGN_MS ? "bon" : quiet < LOST_MS ? "retard" : "coupé";
  }

  /** Inutile d'empiler les sondes derrière un bouchon : elles arriveraient toutes d'un coup. */
  get clogged(): boolean {
    return this.open.size >= 8;
  }
}
