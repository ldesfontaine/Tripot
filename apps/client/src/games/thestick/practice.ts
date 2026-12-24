import { BrHost, HEAVY, Item, TICK_MS, arenaOf, loosen, sealOf, type StickView } from "@tripot/shared";
import type { GameClient } from "../../net/client.js";
import { TheStickScreen } from "./screen.js";

/*
 * Entraînement libre, dans la salle d'attente : le vrai jeu, joué tout seul dans la page contre un
 * mannequin qui se laisse faire. Rien ne passe par le serveur.
 */

/** Ce qui tombe, dans l'ordre : d'abord ce qui se comprend sans mode d'emploi. */
const GIFTS = [Item.Epee, Item.Banane, Item.Poele, Item.Bombe, Item.Gant, Item.Arc, Item.Canon, Item.Grappin];

export function practice(me: { name: string; color: number }): { el: HTMLElement; destroy: () => void } {
  const host = new BrHost([{ id: "moi", ...me }, { id: "mannequin", name: "Mannequin", color: 0xc8c8c8 }], { mode: "ffa", lives: 99, roundSec: 3600, items: false, events: "aucun", arena: "usine" }, Math.floor(Math.random() * 1e9));
  const [mine, dummy] = host.world.fighters;
  Object.assign(mine!, { x: 440, y: 700, face: 1 });
  Object.assign(dummy!, { x: 660, y: 700, face: -1 });
  const ground = arenaOf(host.world);
  const view: StickView = { arena: ground.id, seal: sealOf(ground), ground, mode: "ffa", roundSec: 3600, ended: null, round: 0, wins: [0, 0], goal: 1, last: -1, how: { by: -1, src: 0 }, players: host.world.fighters.map((f) => ({ id: f.id, slot: f.slot, name: f.name, color: f.color, team: f.team })) };
  let feed: (bytes: Uint8Array) => void = () => {};
  const client = {
    state: { playerId: "moi", room: null, resumed: 0, game: { view } },
    onGame: () => () => {},
    onBinary: (fn: (bytes: Uint8Array) => void) => ((feed = fn), () => (feed = () => {})),
    sendBinary: (bytes: Uint8Array) => void host.input("moi", bytes),
    act: () => {},
  };
  const screen = new TheStickScreen({ client: client as unknown as GameClient, isHost: () => false, toast: () => {} });
  screen.el.classList.add("practice");
  let last = performance.now();
  let acc = 0;
  let gift = 0;
  let next = 150;
  const timer = window.setInterval(() => {
    const now = performance.now();
    acc += Math.min(100, now - last);
    last = now;
    for (; acc >= TICK_MS; acc -= TICK_MS) {
      const w = host.world;
      if (w.tick >= next && w.items.filter((i) => i.kind < HEAVY).length < 2 && !mine!.item) {
        next = w.tick + 260;
        w.items.push(loosen(GIFTS[gift++ % GIFTS.length]!, gift % 2 ? 500 : 620, 420, { id: w.nextId++, va: 4, life: 900 }));
      }
      // Le mannequin garde ses coups : on sent la différence entre le premier et le dixième.
      if (dummy!.dmg > 160 && dummy!.act !== 4 && dummy!.ground) dummy!.dmg = 0;
      host.step();
      if (host.hasFreshSnapshot) feed(host.snapshotFor("moi")!);
    }
  }, 8);
  return { el: screen.el, destroy: () => (clearInterval(timer), screen.destroy()) };
}
