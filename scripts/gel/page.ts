/** Page de l'essai de gel : joue aux palets, et note ce qui arrive et ce que l'écran montre. */
import { NetClient, TICK_MS } from "../../packages/shared/src/net/index.ts";
import { palets } from "../../packages/shared/src/net/bench/palets.ts";

export interface Notes {
  /** Heures d'arrivée (ms, horloge de la machine) : le jeu, puis le témoin. */
  jeu: number[];
  temoin: number[];
  /** Chaque image : heure, place, écart à fondre, santé du lien. */
  images: { t: number; x: number; y: number; vx: number; vy: number; health: string }[];
}
const notes: Notes = { jeu: [], temoin: [], images: [] };
(window as unknown as { notes: Notes }).notes = notes;
const clock = () => performance.timeOrigin + performance.now();
const open = (path: string): WebSocket => Object.assign(new WebSocket(`ws://${location.host}/${path}`), { binaryType: "arraybuffer" as const });

const net = new NetClient(palets, 0);
const jeu = open("jeu");
jeu.onmessage = (e) => (notes.jeu.push(clock()), net.receive(new Uint8Array(e.data as ArrayBuffer), performance.now()));
open("temoin").onmessage = () => notes.temoin.push(clock());

let acc = 0;
let last = performance.now();
setInterval(() => {
  const now = performance.now();
  acc += Math.min(250, now - last);
  last = now;
  while (acc >= TICK_MS) {
    acc -= TICK_MS;
    // Un va-et-vient : chaque seconde, il change de sens.
    const bytes = net.tick({ dx: Math.floor(now / 1000) % 2 ? 1 : -1, dy: 0, push: false }, now);
    if (bytes && jeu.readyState === WebSocket.OPEN) jeu.send(bytes);
  }
}, 4);
const frame = (): void => {
  const image = net.image(performance.now());
  if (image?.me) notes.images.push({ t: clock(), x: image.me.x, y: image.me.y, vx: image.me.vx, vy: image.me.vy, health: image.health });
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);
