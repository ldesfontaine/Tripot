import "pixi.js/unsafe-eval";
import { Application, Text } from "pixi.js";
import { Act, Btn, Item, createWorld, stepWorld, type Fighter, type RenderFighter, type World } from "@tripot/shared";
import { BrushMesh } from "../games/thestick/brush-mesh.js";
import { drawStickman, drawTrails } from "../games/thestick/figures.js";
import { Puppet, type Around } from "../games/thestick/puppet.js";

/*
 * Planche de contrôle des animations de TheStick : la vraie simulation joue un geste, chaque ligne en
 * montre les images successives. Outil d'atelier, pas livré avec le jeu.
 */

interface Row {
  name: string;
  /** Ticks entre deux images, et tick de la première. */
  every: number;
  from?: number;
  set?: (f: Fighter, w: World) => void;
  keys: (t: number) => number;
  around?: Partial<Around>;
}

const hold = (a: number, b: number, k: number) => (t: number) => (t >= a && t < b ? k : 0);
const item = (kind: number, uses = 20) => (f: Fighter) => void Object.assign(f, { item: kind, uses });
const hitBy = (vx: number, vy: number, actT: number) => (f: Fighter) => void Object.assign(f, { act: Act.Stun, actT, vx, vy, ground: false, stop: 6 });
const ALL: Record<string, Row[]> = {
  gestes: [
    { name: "repos", every: 9, keys: () => 0 },
    { name: "départ, course", every: 3, keys: () => Btn.Right },
    { name: "freinage", every: 2, from: 28, keys: hold(0, 30, Btn.Right) },
    { name: "demi-tour", every: 2, from: 28, keys: (t) => (t < 30 ? Btn.Right : Btn.Left) },
    { name: "saut, réception", every: 5, keys: hold(2, 40, Btn.Jump) },
    { name: "double saut", every: 4, from: 14, keys: (t) => ((t > 1 && t < 16) || (t > 20 && t < 40) ? Btn.Jump : 0) | Btn.Right },
    { name: "poing, puis l'autre", every: 3, keys: (t) => (t % 19 === 1 ? Btn.Attack : 0) },
    { name: "poing en haut", every: 2, keys: (t) => Btn.Up | (t === 1 ? Btn.Attack : 0) },
    { name: "choc léger", every: 3, set: hitBy(240, -120, 16), keys: () => 0 },
    { name: "projeté", every: 5, set: hitBy(680, -640, 42), keys: () => 0 },
    { name: "bord du vide", every: 5, keys: () => 0, around: { edge: 1 } },
    { name: "victoire", every: 5, keys: () => 0, around: { outcome: 1 } },
    { name: "défaite", every: 9, keys: () => 0, around: { outcome: -1 } },
  ],
  objets: [
    { name: "épée, course", every: 4, set: item(Item.Epee), keys: () => Btn.Right },
    { name: "épée, coup", every: 4, set: item(Item.Epee), keys: (t) => (t === 1 ? Btn.Attack : 0) },
    { name: "épée, en haut", every: 4, set: item(Item.Epee), keys: (t) => Btn.Up | (t === 1 ? Btn.Attack : 0) },
    { name: "poêle", every: 3, set: item(Item.Poele), keys: (t) => (t === 6 ? Btn.Attack : 0) },
    { name: "gant à ressort", every: 4, set: item(Item.Gant), keys: (t) => (t === 6 ? Btn.Attack : 0) },
    { name: "parapluie", every: 3, set: item(Item.Parapluie), keys: (t) => (t === 6 ? Btn.Attack : 0) },
    { name: "poulet", every: 2, set: item(Item.Poulet), keys: (t) => (t === 6 ? Btn.Attack : 0) },
    { name: "arc", every: 8, set: item(Item.Arc), keys: hold(6, 98, Btn.Attack) },
    { name: "extincteur", every: 4, set: item(Item.Extincteur, 110), keys: hold(8, 50, Btn.Attack) },
    { name: "échasse", every: 5, set: item(Item.Pogo), keys: () => Btn.Right },
    { name: "enclume, course", every: 5, set: item(Item.Enclume, 1), keys: () => Btn.Right },
    { name: "banane lancée", every: 3, set: item(Item.Banane, 1), keys: (t) => (t === 12 ? Btn.Attack : 0) },
    { name: "parapluie, plané", every: 6, set: (f) => void Object.assign(f, { item: Item.Parapluie, uses: 8, y: 300 }), keys: () => Btn.Jump | Btn.Right },
  ],
};

export async function stickSheet(host: HTMLElement): Promise<void> {
  const rows = ALL[new URLSearchParams(location.search).get("page") ?? "gestes"]!;
  const N = 15;
  const [W, H] = [122, 128];
  const app = new Application();
  await app.init({ width: W * N + 150, height: H * rows.length, background: 0x8a6a70, antialias: true, preference: "webgl", preserveDrawingBuffer: true, autoStart: false });
  host.append(app.canvas);
  rows.forEach((r, line) => {
    const paint = new BrushMesh();
    app.stage.addChild(paint.mesh);
    const b = paint.begin();
    const w = createWorld([{ id: "a", name: "a", color: 0 }, { id: "b", name: "b", color: 1 }], { mode: "ffa", lives: 9, roundSec: 600, items: false, events: false, arena: "toits" }, 4);
    const f = w.fighters[0]!;
    Object.assign(f, { x: 700, y: 690, vx: 0, vy: 0, ground: true, face: 1, inv: 0 });
    Object.assign(w.fighters[1]!, { act: Act.Dead, actT: 99_999, x: 100 });
    const p = new Puppet();
    const around: Around = { edge: 0, gap: 0, outcome: 0, ...r.around };
    const now = (t: number) => t * 16.67;
    for (let t = 0; t < 40; t++) p.update({ ...f, local: true } as RenderFighter, 16.67, around);
    r.set?.(f, w);
    let shot = 0;
    for (let t = 0; shot < N; t++) {
      stepWorld(w, [r.keys(t), 0]);
      around.gap = Math.max(0, 690 - f.y);
      p.update({ ...f, local: true } as RenderFighter, 16.67, around);
      if (t < (r.from ?? 0) || (t - (r.from ?? 0)) % r.every) continue;
      // Chaque image est ramenée dans sa case ; un saut est montré en plus petit.
      const from = b.verts;
      drawTrails(b, { ...f, local: true } as RenderFighter, p, 0xd96542);
      drawStickman(b, { ...f, local: true } as RenderFighter, p, 0xd96542, now(t), 0, around.gap);
      const s = r.name.includes("saut") || r.name === "projeté" || r.name.includes("plané") ? 0.62 : 1;
      for (let v = from; v < b.verts; v++) {
        b.floats[v * 3] = 150 + shot * W + W / 2 + (b.floats[v * 3]! - f.x) * s;
        b.floats[v * 3 + 1] = line * H + H - 14 + (b.floats[v * 3 + 1]! - 690) * (s === 1 ? 1 : 0.42);
      }
      shot++;
    }
    const label = new Text({ text: r.name, style: { fontFamily: "sans-serif", fontSize: 14, fill: 0xffffff } });
    label.position.set(8, line * H + H / 2);
    app.stage.addChild(label);
    paint.end();
  });
  app.render();
}
