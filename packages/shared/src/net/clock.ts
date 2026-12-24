import { GLIDE, JITTER_MAX, TICK_MS } from "./limits.js";

/*
 * L'heure du serveur vue d'ici, et le retard avec lequel on montre les autres : juste assez pour absorber la gigue.
 * Ce retard glisse vers sa cible ; le temps des autres ralentit ou accélère d'un rien, sans saut.
 */

/**
 * Observation du meilleur trajet : une seconde et douze paquets au moins ; il en faut deux de suite pour croire à un trajet
 * devenu plus long. Sans ce compte, le premier paquet arrivé après un gel suffirait à retarder toute l'image.
 */
const WATCH = 1000;
const ENOUGH = 12;

export class Clock {
  /** Retard du paquet le plus rapide, et du plus rapide en cours d'observation (ms, à une constante près). */
  private best = 0;
  private trial = Infinity;
  private trialEnds = 0;
  private trials = 0;
  private jitter = 20;
  private delay = 0;
  private at = 0;
  private shown = 0;
  private last = 0;
  ready = false;

  constructor(private readonly every: number) {}

  arrived(tick: number, now: number): void {
    const late = now - tick * TICK_MS;
    this.last = tick;
    if (!this.ready) {
      this.best = late;
      this.trialEnds = now + WATCH;
      this.delay = this.target;
      this.at = now;
      this.ready = true;
      return;
    }
    this.trial = Math.min(this.trial, late);
    this.trials++;
    if (late < this.best) this.best = late;
    if (now >= this.trialEnds && this.trials >= ENOUGH) {
      this.trials = 0;
      this.best = this.trial;
      this.trial = Infinity;
      this.trialEnds = now + WATCH;
    }
    // Un paquet très en retard vient d'un pic : retarder tout le monde ensuite n'y changerait rien.
    const over = late - this.best;
    this.jitter = Math.max(20, this.jitter * 0.985, over <= JITTER_MAX ? over : 0);
  }

  private get target(): number {
    return this.best + this.jitter + this.every * TICK_MS;
  }

  /** Avance l'affichage jusqu'à maintenant ; rend le tick à montrer. Il ne recule jamais, et s'arrête faute de nouvelles. */
  view(now: number): number {
    if (!this.ready) return this.shown;
    const dt = Math.max(0, now - this.at);
    this.at = Math.max(this.at, now);
    const gap = this.target - this.delay;
    this.delay += Math.abs(gap) > 200 ? gap : Math.max(-dt * 0.06, Math.min(dt * 0.12, gap));
    return (this.shown = Math.max(this.shown, Math.min((now - this.delay) / TICK_MS, this.last + 2 * GLIDE)));
  }

  /** Le serveur s'était arrêté (pause) : son heure a pris du retard sur la nôtre, le prochain paquet la redonne. */
  restart(): void {
    this.ready = false;
    this.shown = this.last;
    this.trial = Infinity;
    this.trials = 0;
  }

  /** Retard d'affichage, en ticks, sur le tick du serveur. */
  get behind(): number {
    return (this.delay - this.best) / TICK_MS;
  }

  /** Tick du serveur en ce moment : pour les comptes à rebours. */
  server(now: number): number {
    if (!this.ready) return this.last;
    return (now - this.best) / TICK_MS;
  }
}

/** Suit la valeur habituelle, d'un petit pas à la fois : un pic ne la déplace presque pas. */
export const toward = (usual: number, seen: number, step: number): number => usual + Math.max(-step, Math.min(step, seen - usual));
