import { Phase, St, Team, type ActorPose, type Scene } from "@tripot/shared/theheist";

/*
 * Assommé pour de bon, on regarde jouer un équipier plutôt que son propre corps. Le serveur n'en sait rien et n'envoie rien de plus : les places des
 * équipiers sont déjà connues, et l'on ne voit toujours que les adversaires vus depuis sa propre place.
 */

/** Le temps de comprendre ce qui vient d'arriver (ms). */
const PAUSE = 1400;

/** Plus aucun retour cette manche ? Jamais, quand c'est la montre qui compte et non les vies (rythme.ts). */
export const outForGood = (s: Pick<Scene, "phase" | "lives" | "livesMax">, me: Pick<ActorPose, "local" | "team" | "st">): boolean => me.local && me.team === Team.Thief && me.st === St.Down && s.phase === Phase.Play && s.livesMax > 0 && s.lives <= 0;

export class Follow {
  private since = -1;
  private slot = -1;
  private skip = false;

  /** Le joueur demande le suivant. */
  next(): void {
    this.skip = true;
  }
  /** Qui la caméra suit en ce moment : moi, ou un équipier encore debout. */
  pick(s: Pick<Scene, "phase" | "lives" | "livesMax" | "actors">, me: ActorPose, now: number): ActorPose {
    if (!outForGood(s, me)) {
      this.since = this.slot = -1;
      this.skip = false;
      return me;
    }
    if (this.since < 0) (this.since = now), (this.skip = false);
    if (now - this.since < PAUSE) return me;
    const up = (a: ActorPose | undefined): a is ActorPose => !!a && a.slot !== me.slot && a.team === me.team && a.seen && !a.gone && a.st !== St.Down;
    const { actors } = s;
    const held = actors[this.slot];
    if (up(held) && !this.skip) return held;
    // Le suivant dans l'ordre ; au début, le premier.
    const from = this.slot;
    for (let k = 1; k <= actors.length; k++) {
      const a = actors[(from + k + actors.length) % actors.length];
      if (up(a)) return (this.skip = false), (this.slot = a.slot), a;
    }
    this.skip = false;
    return (this.slot = -1), me;
  }
}
