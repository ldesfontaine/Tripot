import { MAP_IDS, Team, type HeistView, type MapId } from "@tripot/shared/theheist";
import type { GameClient } from "../../net/client.js";
import { h } from "../../ui/dom.js";
import { Alone } from "./alone.js";
import { TheHeistScreen } from "./screen.js";

/*
 * S'entraîner, depuis la salle : le vrai jeu, seul dans la page, en plein écran. Ni adversaire, ni horloge, ni victoire : on essaie le lieu, les deux
 * rôles et les deux vues. Rien ne passe par le serveur.
 */

const PLACES: Record<MapId, string> = { rue: "Rue", casino: "Casino", metro: "Métro" };
const TICK_MS = 1000 / 60;

export function practice(me: { name: string; color: number }, o: { map: string; close: () => void }): { el: HTMLElement; destroy: () => void } {
  let map: MapId = MAP_IDS.find((m) => m === o.map) ?? "casino";
  let team: number = Team.Thief;
  const alone = new Alone(me, map, team);
  const { host } = alone;
  let feed: (bytes: Uint8Array) => void = () => {};
  let tell: (v: HeistView) => void = () => {};
  const client = {
    state: { playerId: "moi", room: null, resumed: 0, game: { view: alone.view() } },
    onGame: (fn: (v: HeistView) => void) => ((tell = fn), () => (tell = () => {})),
    onBinary: (fn: (bytes: Uint8Array) => void) => ((feed = fn), () => (feed = () => {})),
    sendBinary: (bytes: Uint8Array) => void host.input("moi", bytes),
    act: (a: { t: string }) => void (a.t === "room.leave" && o.close()),
  };
  const screen = new TheHeistScreen({ client: client as unknown as GameClient, isHost: () => false, toast: () => {} });
  let round = -1;
  const show = (): void => {
    // Une manche neuve : on regarde du côté où l'on arrive.
    if (host.world.round !== round) (round = host.world.round), screen.face(alone.facing);
    tell(alone.view());
  };
  show();

  // Rôle et lieu se changent quand la souris est libre : Échap, puis un clic.
  const choose = <T,>(list: readonly (readonly [T, string])[], now: () => T, set: (v: T) => void): HTMLElement => {
    const row = h("div", { class: "segmented" });
    const draw = (): void => row.replaceChildren(...list.map(([v, text]) => h("button", { class: v === now() ? "seg active" : "seg", on: { click: () => (set(v), alone.begin(map, team), show(), draw()) } }, text)));
    draw();
    return row;
  };
  const bar = h(
    "div",
    { class: "heist-try" },
    choose([[Team.Thief, "Voleur"], [Team.Guard, "Vigile"]], () => team as 0 | 1, (v) => (team = v)),
    choose(MAP_IDS.map((m) => [m, PLACES[m]] as const), () => map, (v) => (map = v)),
    h("button", { class: "btn", on: { click: o.close } }, "Quitter l'entraînement"),
  );
  const el = h("div", { class: "heist-practice" }, screen.el, bar);
  // La souris est au jeu : les boutons s'effacent.
  const onLock = (): void => void el.classList.toggle("playing", el.contains(document.pointerLockElement));
  document.addEventListener("pointerlockchange", onLock);

  let last = performance.now();
  let acc = 0;
  const timer = window.setInterval(() => {
    const now = performance.now();
    acc += Math.min(100, now - last);
    last = now;
    for (; acc >= TICK_MS; acc -= TICK_MS) {
      if (alone.step()) show();
      if (host.fresh) feed(host.snapshotFor("moi")!);
    }
  }, 8);
  return { el, destroy: () => (clearInterval(timer), document.removeEventListener("pointerlockchange", onLock), screen.destroy()) };
}
