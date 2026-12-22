/** Un coup joué à la place d'un joueur absent ou inactif. */
export interface AutoEvent {
  e: "auto";
  p: string;
}

interface Logged {
  log: { e: string; p?: unknown }[];
}

/**
 * Signale dans le journal et les événements que la partie joue pour `pid`. Une seule annonce par
 * tour, placée avant ce qui est joué : l'absent peut aussi la relire à son retour.
 */
export function announceAuto<S extends Logged>(before: S, played: { state: S; events: S["log"] }, pid: string, max: number): { state: S; events: S["log"] } {
  const turn = before.log.map((x) => x.e).lastIndexOf("turn");
  if (before.log.slice(turn + 1).some((x) => x.e === "auto" && x.p === pid)) return played;
  const notice: AutoEvent = { e: "auto", p: pid };
  const log = [...played.state.log];
  log.splice(Math.max(0, log.length - played.events.length), 0, notice);
  return { state: { ...played.state, log: log.slice(-max) }, events: [notice, ...played.events] };
}
