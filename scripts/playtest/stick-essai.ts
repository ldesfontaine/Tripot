#!/usr/bin/env tsx
/*
 * Banc d'essai de TheStick pour un testeur qui ne peut pas jouer en temps réel (un agent) : il décrit
 * une suite de touches, la vraie page les joue d'un trait contre des robots, avec la connexion voulue,
 * et l'outil rend une planche d'images et un journal de ce que le joueur a fait et subi.
 *
 *   tsx scripts/playtest/stick-essai.ts essai.json dossier-de-sortie
 *
 * essai.json :
 *   { "arene": "train", "joueurs": 3, "robots": true, "aller_retour": 300, "gigue": 20, "pertes": 0.02,
 *     "qualite": "haute", "secondes": 6, "image_toutes_les": 400, "objets": true,
 *     "evenements": [[1500, 13]], "donner": [[500, 2]], "depart": [800, 650],
 *     "touches": [[0, 600, "droite"], [300, 150, "saut"], [900, 80, "haut+frapper"]] }
 *
 * Temps en millisecondes. Une touche : [début, durée, "gauche|droite|haut|bas|saut|frapper|utiliser", réunies par +].
 * « evenements » : [instant, numéro] (voir HAZARDS) ; « donner » : [instant, numéro d'objet] (voir ITEMS).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Act, HAZARDS, ITEMS, type BrEvent } from "../../packages/shared/src/index.ts";
import { launchBrowser } from "../lib/harness.mjs";
import { stickStage } from "../lib/stick-stage.ts";
import { blind } from "../lib/tape.mjs";

interface Essai {
  arene: string; joueurs?: number; robots?: boolean; aller_retour?: number; gigue?: number; pertes?: number; qualite?: string;
  secondes?: number; image_toutes_les?: number; objets?: boolean; evenements?: [number, number][]; donner?: [number, number][];
  depart?: [number, number]; touches?: [number, number, string][];
}
const CODES: Record<string, string> = { gauche: "KeyA", droite: "KeyD", haut: "KeyW", bas: "KeyS", saut: "Space", frapper: "KeyI", utiliser: "KeyO" };
const [file, out = "e2e-out/essai"] = process.argv.slice(2);
const e = JSON.parse(readFileSync(file!, "utf8")) as Essai;
mkdirSync(out, { recursive: true });
const names = ["Robot 1", "Robot 2", "Robot 3"].slice(0, (e.joueurs ?? 2) - 1).concat("Moi");
const browser = await launchBrowser();
const s = await stickStage(browser, e.arene, names, { width: 1280, height: 720, quality: e.qualite ?? "haute", robots: e.robots ?? true, player: { rtt: e.aller_retour ?? 25, jitter: e.gigue ?? 3, loss: e.pertes ?? 0 }, settings: { events: "aucun", items: e.objets ?? false } });
s.page.setDefaultTimeout(120_000);
const log: string[] = [];
s.page.on("pageerror", (x) => log.push(`ERREUR dans la page : ${x.message}`));
const me = () => s.world.fighters[s.slot]!;
const who = (k: number) => (k === s.slot ? "moi" : (s.world.fighters[k]?.name ?? "personne"));
const say = (t: number, ev: BrEvent): string | null => {
  const at = `${String(Math.round(t)).padStart(5)} ms`;
  if (ev.e === "hit") return `${at}  ${ev.a === ev.v ? "le décor" : who(ev.a)} touche ${who(ev.v)} (projection ${ev.kb})`;
  if (ev.e === "ko") return `${at}  KO : ${who(ev.v)}`;
  if (ev.e === "pick") return `${at}  ${who(ev.p)} ramasse : ${ITEMS[ev.kind]?.name}`;
  if (ev.e === "respawn" || ev.e === "bounce" || ev.e === "slip") return ev.p === s.slot ? `${at}  moi : ${{ respawn: "réapparition", bounce: "rebond", slip: "glissade" }[ev.e]}` : null;
  if (ev.e === "clang") return `${at}  coup sans effet`;
  return null;
};
await blind(s.page, true);
await s.play(90);
Object.assign(me(), { inv: 0, ...(e.depart ? { x: e.depart[0], y: e.depart[1], vx: 0, vy: 0 } : {}) });
s.events.length = 0;
const every = e.image_toutes_les ?? 500;
const total = Math.min(30, e.secondes ?? 6) * 1000;
const held = new Set<string>();
const shots: string[] = [];
const TICK = 1000 / 60;
for (let t = 0; t < total; t += TICK) {
  const want = new Set((e.touches ?? []).filter(([a, d]) => t >= a && t < a + d).flatMap(([, , k]) => k.split("+").map((x) => CODES[x.trim()] ?? "")));
  const change = [...new Set([...want, ...held])].filter((c) => c && want.has(c) !== held.has(c)).map((code) => [code, want.has(code)] as const);
  if (change.length) await s.page.evaluate((l) => l.forEach(([code, on]) => window.dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code }))), change);
  held.clear();
  for (const c of want) held.add(c);
  for (const [at, kind] of e.evenements ?? []) if (at >= t && at < t + TICK) (s.hazard(kind, 12_345), log.push(`${String(Math.round(t)).padStart(5)} ms  annonce : ${HAZARDS[kind]?.name}`));
  for (const [at, kind] of e.donner ?? []) if (at >= t && at < t + TICK) Object.assign(me(), { item: kind, uses: ITEMS[kind]!.uses });
  const shoot = t % every < TICK;
  if (shoot) await blind(s.page, false);
  await s.play(1);
  if (shoot) {
    const seen = await s.page.evaluate(() => (window as unknown as { __thestick: { local(): { x: number; y: number } | null } }).__thestick.local());
    const f = me();
    log.push(`${String(Math.round(t)).padStart(5)} ms  image ${shots.length} : à l'écran ${Math.round(seen?.x ?? 0)},${Math.round(seen?.y ?? 0)} ; pour le serveur ${Math.round(f.x)},${Math.round(f.y)}, ${Object.keys(Act).find((k) => Act[k as keyof typeof Act] === f.act)}, ${f.ground ? "au sol" : "en l'air"}, dégâts ${Math.round(f.dmg)}, vies ${f.lives}, objet ${ITEMS[f.item]?.name ?? "aucun"}`);
    const png = await s.page.screenshot({ type: "jpeg", quality: 88 });
    shots.push(png.toString("base64"));
    await blind(s.page, true);
  }
  for (const ev of s.events.splice(0)) {
    const line = say(t, ev);
    if (line) log.push(line);
  }
}
// Une planche par lot de douze images.
const sheet = await browser.newPage({ viewport: { width: 1800, height: 1012 } });
for (let k = 0; k * 9 < shots.length; k++) {
  await sheet.setContent(`<body style="margin:0;background:#18131f;display:grid;grid-template-columns:repeat(3,600px)">${shots.slice(k * 9, k * 9 + 9).map((b, i) => `<div style="position:relative;height:337px"><img width=600 src="data:image/jpeg;base64,${b}"><b style="position:absolute;right:8px;bottom:6px;font:18px sans-serif;color:#fff;background:#0008;padding:2px 6px">${k * 9 + i}</b></div>`).join("")}`);
  await sheet.waitForTimeout(150);
  await sheet.screenshot({ path: `${out}/planche-${k}.png` });
}
const corrections = await s.page.evaluate(() => (window as unknown as { __thestick: { corrections(): number[] } }).__thestick.corrections());
corrections.sort((a, b) => a - b);
log.push(`corrections de prédiction : médiane ${(corrections[Math.floor(corrections.length / 2)] ?? 0).toFixed(1)} px, pire ${(corrections.at(-1) ?? 0).toFixed(0)} px`);
writeFileSync(`${out}/journal.txt`, log.join("\n") + "\n");
console.log(log.join("\n"));
await s.close();
await browser.close();
process.exit(0);
