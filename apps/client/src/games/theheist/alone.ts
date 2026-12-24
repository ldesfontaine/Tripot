import { HeistHost, Phase, Team, startRound, type HeistView, type MapId } from "@tripot/shared/theheist";

/*
 * Une partie pour soi, sans horloge ni vainqueur : le vrai moteur, une seule personne, et une manche neuve chaque fois qu'on change de rôle ou de
 * lieu, ou qu'un objet sort. Sert à s'entraîner (practice.ts).
 */
const ROUNDS = 400;
/** L'horloge ne descend jamais : il reste toujours une heure (ticks). */
const LONG = 3600 * 60;
/** Après un vol, les sorties se forcent presque tout de suite : on vient les essayer, pas attendre une minute (ticks). */
const SOON = 10 * 60;

export class Alone {
  readonly host: HeistHost;

  constructor(me: { name: string; color: number }, private map: MapId, private team: number = Team.Thief, seed = Math.floor(Math.random() * 1e9)) {
    this.host = new HeistHost([{ id: "moi", ...me }], { maxPlayers: 6, map, rounds: ROUNDS, roundSec: 3600 }, seed);
    // Tout le lieu, même seul.
    this.host.world.small = false;
    this.begin();
  }

  /** Seul, on est voleur aux manches paires et vigile aux autres (guardsOf, sim.ts). */
  begin(map = this.map, team = this.team): void {
    (this.map = map), (this.team = team);
    const w = this.host.world;
    const next = w.round + (w.round % 2 === team ? 2 : 1);
    const round = next < ROUNDS ? next : team;
    w.maps[round] = map;
    startRound(w, round);
    w.phase = Phase.Play;
    w.results.length = 0;
  }

  /** Vers où l'on regarde en arrivant. */
  get facing(): number {
    return this.host.world.actors[0]!.body.face;
  }

  /** Un pas. Vrai si la vue a changé. */
  step(): boolean {
    const w = this.host.world;
    w.phaseEnd = w.tick + LONG;
    const changed = this.host.step();
    if (w.fled) w.openAt = Math.min(w.openAt, w.fled + SOON);
    if (w.phase === Phase.Play) return changed;
    this.begin();
    return true;
  }

  view(): HeistView {
    const w = this.host.world;
    return { round: w.round, rounds: ROUNDS, players: w.actors.map((a) => ({ id: a.id, slot: a.slot, name: a.name, color: a.color, team: a.team, away: false, points: 0 })), results: [], ended: null };
  }
}
