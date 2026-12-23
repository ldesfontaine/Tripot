/*
 * Le même combat, écrit d'avance, joué par la version d'ici : cinq coups, du plus faible à celui qui éjecte. Pour
 * comparer deux versions, on lance ce script dans chacune.   tsx scripts/film-frappe.ts sortie.gif
 */
import { Btn, Item, type World } from "../packages/shared/src/index.ts";
import { gif } from "./lib/gif.ts";
import { launchBrowser } from "./lib/harness.mjs";
import { stickStage } from "./lib/stick-stage.ts";

const out = process.argv[2] ?? "frappe.gif";
/** Dégâts de la victime, arme, coup vers le haut, et portée à laquelle il frappe. */
const SCENES = [
  { dmg: 0, item: 0, up: false, reach: 52 },
  { dmg: 25, item: 0, up: false, reach: 52 },
  { dmg: 45, item: 0, up: true, reach: 14 },
  { dmg: 40, item: Item.Epee, up: false, reach: 66 },
  { dmg: 95, item: 0, up: false, reach: 52 },
];
const LENGTH = 78;
let t = -1;
let struck = false;
const keys = (w: World): number[] => {
  const [a, v] = w.fighters as [World["fighters"][0], World["fighters"][0]];
  if (w.tick < 70) return [0, 0];
  t++;
  const k = Math.floor(t / LENGTH);
  const c = SCENES[Math.min(k, SCENES.length - 1)]!;
  if (t % LENGTH === 0 && k < SCENES.length) {
    struck = false;
    for (const f of [a, v]) Object.assign(f, { y: 700, vx: 0, vy: 0, act: 0, actT: 0, stop: 0, inv: 0, ground: true, combo: 0, uses: 9, cd: 0 });
    Object.assign(a, { x: 560, face: 1, item: c.item });
    Object.assign(v, { x: 760, face: -1, item: 0, dmg: c.dmg });
  }
  const gap = v.x - a.x;
  if (t % LENGTH < 6 || struck) return [0, 0];
  if (gap > c.reach + 22) return [Btn.Right, 0];
  struck = true;
  return [Btn.Attack | (c.up ? Btn.Up : 0), 0];
};

const browser = await launchBrowser();
const s = await stickStage(browser, "usine", ["Ana", "Bob"], { width: 1280, height: 720, seed: 3, rounds: 9, settings: { events: "aucun", items: false, lives: 9 }, robots: keys });
await s.page.evaluate(() => document.querySelectorAll<HTMLElement>(".stick-keys, .stick-hint, .stick-hud, .chat, .chat-toggle, .stick-word").forEach((e) => (e.style.visibility = "hidden")));
await s.play(72);
// Le même morceau d'écran, au pixel près, centré sur le combat.
const cam = await s.page.evaluate(() => (window as unknown as { __thestick: { camera(): { x: number; y: number; z: number; w: number; h: number } } }).__thestick.camera());
const [W, H] = [620, 350];
const [cx, cy] = [(880 - cam.x) * cam.z + cam.w / 2, (600 - cam.y) * cam.z + cam.h / 2 + 53];
const clip = { x: Math.round(Math.max(0, Math.min(1280 - W, cx - W / 2))), y: Math.round(Math.max(53, Math.min(720 - H, cy - H / 2))), width: W, height: H };
const frames: Buffer[] = [];
for (let k = 0; k < SCENES.length * LENGTH; k += 2) {
  await s.play(2);
  frames.push(await s.page.screenshot({ type: "jpeg", quality: 92, clip }));
}
await gif(browser, frames, out, 620, 30, 2_000_000, 14);
await s.close();
await browser.close();
console.log(out, frames.length, "images, bonhomme de", Math.round(76 * cam.z), "px");
process.exit(0);
