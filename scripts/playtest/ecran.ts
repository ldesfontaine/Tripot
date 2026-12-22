#!/usr/bin/env tsx
/*
 * Jouer à un plateau par le vrai écran, pour un agent qui découvre le jeu : la page est ouverte à sa place,
 * des robots tiennent les autres sièges, et chaque commande est un appel court. Il voit ce que voit un joueur
 * (une photo), clique et survole comme lui ; rien d'autre.
 *   tsx scripts/playtest/ecran.ts monoflop 4701 [tours]        puis, dans un autre terminal :
 *   ROOT=dossier : une construction figée, pour continuer à travailler pendant l'essai
 *   curl -s localhost:4701/voir                 attend que ce soit à lui (45 s au plus), rend le chemin d'une photo
 *   curl -s "localhost:4701/clic?x=640&y=400"   clique, puis rend une photo ; /survol, /touche?k=Escape de même
 *   curl -s "localhost:4701/ecrire?texte=300"   remplit le champ actif
 */
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { BotClient } from "../lib/bot-client.ts";
import { createRoom, start, withTripot } from "../lib/harness.mjs";
import { blind, installBlinds } from "../lib/tape.mjs";

const [game = "monoflop", port = "4701", length] = process.argv.slice(2);
const out = `/tmp/ecran-${port}`;
mkdirSync(out, { recursive: true });

const code = await withTripot(`écran ${game}`, async ({ join, invite, hostLink, log }) => {
  const page = await join("Camille", hostLink, { query: "debug", viewport: { width: 1366, height: 768 }, before: async (p) => {
    await installBlinds(p);
    await p.addInitScript(() => localStorage.setItem("tripot.qualite", "basse"));
  } });
  const link = await createRoom(page, game, "Essai");
  const bots = [];
  for (const n of ["Bob", "Cleo"]) bots.push(await BotClient.join(await invite(n), n, 900, link));
  await page.waitForTimeout(800);
  const key = game === "monoflop" ? "maxRounds" : "months";
  // L'hôte est dans la page : ses réglages passent par le même protocole que ses clics.
  const field = page.locator(".field", { hasText: game === "monoflop" ? "Limite de tours" : "Nombre de mois" });
  const want = Number(length ?? (key === "maxRounds" ? 15 : 1));
  for (let k = 0; k < 60; k++) {
    const now = Number(((await field.locator(".stepper-value").textContent()) ?? "0").replace(/\D/g, ""));
    if (now === want) break;
    await field.locator(`button[aria-label=${now > want ? "moins" : "plus"}]`).dispatchEvent("click");
    await page.waitForTimeout(200);
  }
  await start(page);
  await page.locator(".seat:nth-child(3) .face canvas").waitFor({ timeout: 120_000 });
  await blind(page, true);
  let shots = 0;
  const photo = async () => {
    await blind(page, false);
    await page.evaluate(() => new Promise<void>((ok) => {
      let n = 0;
      const next = () => (++n > 3 ? ok() : requestAnimationFrame(next));
      requestAnimationFrame(next);
      setTimeout(ok, 6000);
    }));
    const path = `${out}/${String(++shots).padStart(3, "0")}.jpg`;
    await page.screenshot({ path, type: "jpeg", quality: 80 });
    await blind(page, true);
    return path;
  };
  /** À lui de jouer, ou quelque chose l'attend : un bouton d'action, une carte à lire, une offre, la fin. */
  const mine = () => page.evaluate(() => !!document.querySelector(".actions .btn:not(.pass), .offers .offer, .podium:not([hidden]), .modal-card") && document.querySelector(".table")?.getAttribute("aria-busy") !== "true");
  const wait = async (ms: number) => {
    for (const end = Date.now() + ms; Date.now() < end && !(await mine()); ) await page.waitForTimeout(250);
  };
  await new Promise<void>((done) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url!, "http://x");
      const q = (k: string) => url.searchParams.get(k) ?? "";
      void (async () => {
        const at = [Number(q("x")), Number(q("y"))] as const;
        switch (url.pathname) {
          case "/voir":
            await wait(45_000);
            break;
          case "/clic":
            await page.mouse.click(...at);
            await page.waitForTimeout(500);
            break;
          case "/survol":
            await page.mouse.move(...at);
            await page.waitForTimeout(500);
            break;
          case "/touche":
            await page.keyboard.press(q("k"));
            await page.waitForTimeout(500);
            break;
          case "/ecrire":
            await page.keyboard.press("Control+A");
            await page.keyboard.type(q("texte"));
            break;
          case "/fin":
            res.end("terminé\n");
            server.close();
            return done();
          default:
            return void res.writeHead(404).end("voir, clic, survol, touche, ecrire, fin\n");
        }
        res.end(`${await photo()}\n${(await mine()) ? "à toi" : "les autres jouent, ou une animation est en cours"}\n`);
      })().catch((e) => res.writeHead(500).end(`${e}\n`));
    });
    server.listen(Number(port), "127.0.0.1", () => log(`prêt sur ${port}`));
  });
  for (const b of bots) b.close();
}, process.env.ROOT ? { root: process.env.ROOT } : {});
process.exit(code);
