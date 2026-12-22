/*
 * Première partie d'un inconnu : une vraie page ouverte sur TheStick, sans mode d'emploi. L'essayeur ne
 * voit que des images et n'a que son clavier et sa souris ; l'outil note, sans le lui dire, combien de
 * temps de jeu il lui faut pour son premier coup, son premier objet et son premier lancer.
 *
 *   tsx scripts/playtest/stick-decouverte.ts salle|combat|loin port dossier   (loin : 300 ms, gigue, pertes)
 *   curl "http://127.0.0.1:port/?suite=D 400,I 80,attends 500,clic gauche 60"
 *
 * Une touche est nommée par la lettre gravée sur un clavier AZERTY ; « D+I 200 » en tient deux. La page
 * n'avance que pendant les commandes : réfléchir ne coûte rien, sauf qu'un combat, lui, ne s'arrête pas.
 */
import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { loadConfig } from "../../apps/server/src/config.ts";
import { InviteStore, inviteLink } from "../../apps/server/src/invites.ts";
import { createTripotServer } from "../../apps/server/src/server.ts";
import { BotClient } from "../lib/bot-client.ts";
import { PASSWORD, launchBrowser } from "../lib/harness.mjs";
import { stickStage } from "../lib/stick-stage.ts";
import { blind, freeze, installClock, step } from "../lib/tape.mjs";

const [mode = "salle", port = "8821", out = "e2e-out/decouverte"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const TICK = 1000 / 60;
const NAMES: Record<string, string> = { espace: "Space", entrée: "Enter", gauche: "ArrowLeft", droite: "ArrowRight", haut: "ArrowUp", bas: "ArrowDown", maj: "ShiftLeft", ctrl: "ControlLeft" };
const AZERTY: Record<string, string> = { a: "KeyQ", q: "KeyA", z: "KeyW", w: "KeyZ", m: "Semicolon" };
const code = (k: string) => NAMES[k] ?? AZERTY[k] ?? (/^[a-z]$/.test(k) ? `Key${k.toUpperCase()}` : /^\d$/.test(k) ? `Digit${k}` : "");

let page: Page;
/** À effacer en partant : le dossier du serveur d'essai. */
let tidy: () => unknown = () => {};
let play: (ticks: number) => Promise<void>;
/** Ce qu'il a réussi : coups, objets, lancers. */
let done: () => Promise<{ coup: number; objet: number; lancer: number }>;
if (mode === "salle") {
  const dir = mkdtempSync(join(tmpdir(), "tripot-decouverte-"));
  tidy = () => rmSync(dir, { recursive: true, force: true });
  const invites = new InviteStore(dir);
  const srv = createTripotServer(loadConfig({ TRIPOT_PORT: "0", TRIPOT_DATA_DIR: dir, TRIPOT_STATIC_DIR: "apps/client/dist" }, process.cwd()), invites);
  const base = `http://127.0.0.1:${(await srv.listen()).port}`;
  const host = await BotClient.join(inviteLink(base, invites.create("hote").token), "Sacha");
  await host.act({ t: "room.create", game: "thestick" });
  page = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: "fr-FR" })).newPage();
  await page.addInitScript("globalThis.__name ??= (f) => f");
  page.setDefaultTimeout(120_000);
  await installClock(page);
  await page.goto(`${inviteLink(base, invites.create("Moi").token)}&salon=${host.room!.salon}`);
  await page.fill("#pseudo", "Moi");
  await page.fill("#mot-de-passe", PASSWORD);
  await page.keyboard.press("Enter");
  await page.locator(".stick.practice canvas").waitFor({ timeout: 60_000 });
  await freeze(page);
  play = async (ticks) => {
    for (let k = 0; k < ticks; k++) await step(page, TICK);
  };
  done = () =>
    page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("tripot.stick.appris") ?? "{}") as Record<string, number>;
      return { coup: (s.hit ?? 0) + (s.up ?? 0), objet: s.take ?? 0, lancer: s.toss ?? 0 };
    });
} else {
  const s = await stickStage(browser, "chantier", ["Sacha", "Moi"], { width: 1366, height: 768, player: mode === "loin" ? { rtt: 300, jitter: 20, loss: 0.02 } : { rtt: 25, jitter: 3, loss: 0 }, settings: { events: "normal", lives: 1 }, pool: ["chantier", "hotel", "usine", "roue"] });
  page = s.page;
  tidy = () => s.close();
  play = (n) => s.play(n);
  const seen = { coup: 0, objet: 0, lancer: 0 };
  let last = 0;
  done = async () => {
    for (const e of s.events.splice(0)) {
      if (e.e === "hit" && e.a === s.slot && e.v !== s.slot) seen.coup++;
      if (e.e === "pick" && e.p === s.slot) seen.objet++;
    }
    const mine = s.world.projectiles.filter((p) => p.owner === s.slot).length;
    if (mine > last) seen.lancer++;
    last = mine;
    return seen;
  };
}
page.setDefaultTimeout(120_000);
const sheet = await browser.newPage({ viewport: { width: 1840, height: 1040 } });
const first: Record<string, number> = {};
let now = 0;
let round = 0;

async function act(suite: string): Promise<string> {
  const shots: { t: number; png: string }[] = [];
  const steps = suite.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12);
  const total = steps.reduce((a, s) => a + Math.min(3000, Number(/(\d+)\s*$/.exec(s)?.[1] ?? 100)), 0);
  const every = Math.max(130, total / 8);
  let next = now;
  const shoot = async () => {
    await blind(page, false);
    await play(1);
    now += TICK;
    shots.push({ t: now, png: (await page.screenshot({ type: "jpeg", quality: 85 })).toString("base64") });
    await blind(page, true);
  };
  await blind(page, true);
  for (const s of steps) {
    const ms = Math.min(3000, Number(/(\d+)\s*$/.exec(s)?.[1] ?? 100));
    const what = s.replace(/\d+\s*$/, "").trim().toLowerCase();
    const click = /clic/.test(what) ? (/droit/.test(what) ? "right" : "left") : null;
    const keys = click || /attend/.test(what) ? [] : what.split("+").map((k) => code(k.trim())).filter(Boolean);
    for (const k of keys) await page.keyboard.down(k);
    if (click) {
      await page.mouse.move(mode === "salle" ? 250 : 700, 380);
      await page.mouse.down({ button: click });
    }
    for (let t = 0; t < ms; t += TICK) {
      if (now >= next) {
        next += every;
        await shoot();
      } else {
        await play(1);
        now += TICK;
      }
      for (const [k, n] of Object.entries(await done()))
        if (n && !(k in first)) {
          first[k] = Math.round(now);
          appendFileSync(`${out}/mesures.txt`, `${mode} : premier ${k} à ${(now / 1000).toFixed(1)} s de jeu (commande ${round + 1})\n`);
        }
    }
    for (const k of keys) await page.keyboard.up(k);
    if (click) await page.mouse.up({ button: click });
  }
  await shoot();
  const file = `${out}/vue-${++round}.png`;
  await sheet.setContent(`<body style="margin:0;background:#18131f;display:grid;grid-template-columns:repeat(${shots.length > 4 ? 3 : 2},1fr)">${shots.slice(-9).map((s) => `<div style="position:relative"><img style="width:100%;display:block" src="data:image/jpeg;base64,${s.png}"><b style="position:absolute;right:6px;bottom:4px;font:16px sans-serif;color:#fff;background:#000a;padding:1px 6px">${(s.t / 1000).toFixed(1)} s</b></div>`).join("")}`);
  await sheet.waitForTimeout(120);
  await sheet.screenshot({ path: file, fullPage: true });
  return file;
}

let queue = Promise.resolve("");
createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname === "/fin") {
    res.end("fini\n");
    setTimeout(async () => {
      await tidy();
      await browser.close();
      process.exit(0);
    }, 200);
    return;
  }
  queue = queue.then(() => act(url.searchParams.get("suite") ?? "attends 100")).catch((e: Error) => `erreur : ${e.message}`);
  void queue.then((f) => res.end(`${f}\n`));
}).listen(Number(port), "127.0.0.1", () => console.log(`prêt sur ${port}`));
