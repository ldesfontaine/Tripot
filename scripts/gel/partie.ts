/*
 * Une vraie partie de TheHeist (ou de TheStick) dans deux navigateurs : l'hôte à côté du serveur, l'invité derrière routeur.py, dont les
 * paquets sont retardés, retenus ou perdus par un vrai réseau IP. Deux robots jouent ; on note ce que chaque écran montre.
 *   pnpm build && pnpm antilag:partie [aller-retour ms] [heist|stick]
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { pilotFight } from "../lib/bots.mjs";
import { PASSWORD, click, createRoom, launchBrowser, setToLimit, start, withTripot } from "../lib/harness.mjs";
import { installBlinds } from "../lib/tape.mjs";
import { St } from "../../packages/shared/src/games/theheist/body.ts";
import { autopilot } from "../theheist/pilote.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const [role, dir = "", rttArg] = process.argv.slice(2);
/** TheStick : mêmes gels, mêmes relevés ; seuls changent les robots et l'unité (la course fait 7,2 px par tick, contre 0,08 m). */
const STICK = process.env.GEL_JEU ? process.env.GEL_JEU === "stick" : dir === "stick";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const FREEZES = [[500, "retenir"], [1000, "retenir"], [2000, "retenir"], [500, "perdre"], [1500, "perdre"]] as const;
const SPACE = 8000;

/** Ce qu'un écran montre, 60 fois par seconde : lui, l'autre, et si la connexion a tenu. */
interface Sample { t: number; me: [number, number] | null; st: number; foe: [number, number] | null; fst: number }
const watch = (page: Page) =>
  page.evaluate(() => {
    const w = window as any;
    const list: unknown[] = (w.__suivi = []);
    if (w.__thestick)
      return void setInterval(() => {
        const s = w.__thestick.fighters();
        const [a, b] = [s.find((o: any) => o.slot === w.__thestick.slot()), s.find((o: any) => o.slot !== w.__thestick.slot())];
        // Projeté, mort ou tout juste revenu : ses bonds sont voulus, comme une chute dans TheHeist (4).
        const st = (o: any) => (!o ? -1 : o.act >= 3 || o.inv > 0 ? 4 : 0);
        if (a && b) list.push({ t: Date.now(), me: [a.x, a.y], st: st(a), foe: [b.x, b.y], fst: st(b) });
      }, 1000 / 60);
    setInterval(() => {
      const h = w.__heist;
      const s = h?.net()?.scene(performance.now(), 1);
      if (!s || s.phase !== 1) return;
      const a = s.actors[h.slot()];
      const b = s.actors.find((o: any) => o.slot !== h.slot());
      list.push({ t: Date.now(), me: a ? [a.x, a.y] : null, st: a?.st ?? -1, foe: b && b.vis > 0.5 ? [b.x, b.y] : null, fst: b?.st ?? -1 });
    }, 1000 / 60);
  });
const inGame = (p: Page) => p.waitForFunction(() => !!(window as any).__thestick?.local() || (!!(window as any).__heist?.scene() && !!(window as any).__heist.local()), null, { timeout: 60_000 });
const drive = (p: Page) => (STICK ? pilotFight(p) : p.evaluate(autopilot));
const file = (name: string) => join(dir, name);
const wait = async (name: string) => {
  for (let k = 0; !existsSync(file(name)); k++) {
    if (k > 900) throw new Error(`rien reçu : ${name}`);
    await sleep(100);
  }
  await sleep(50);
  return readFileSync(file(name), "utf8");
};
const collect = (p: Page) => p.evaluate(() => ({ suivi: (window as any).__suivi, corrections: ((window as any).__thestick ?? (window as any).__heist).corrections(), closes: (window as any).__closes ?? [] }));

if (role === "hote") {
  // Côté serveur : le serveur, l'hôte, et le chef d'orchestre des gels.
  process.exitCode = await withTripot("gel:partie", async ({ join: enter, invite, hostLink, base, log }) => {
    const a = await enter("Ana", hostLink, { query: "debug&fast", before: installBlinds });
    const salon = await createRoom(a, STICK ? "thestick" : "theheist");
    if (STICK) for (const [name, way] of [["Manches à gagner", "plus"], ["Durée d'une manche, au plus", "plus"], ["Vies par manche", "plus"]] as const) await setToLimit(a, name, way);
    await click(a, STICK ? '.seg:has-text("La Grande Roue")' : '.seg:text-is("Rue")');
    const door = await invite("Bob");
    const far = (url: string) => url.replace(/127\.0\.0\.1/, "10.9.0.1");
    writeFileSync(file("porte"), far(door.replace(`${base}/`, `${base}/?debug&fast`)) + `&${/#(salon=[\w-]+)/.exec(salon)![1]}`);
    await wait("pret");
    await start(a);
    await inGame(a);
    await wait("joue");
    await drive(a);
    await watch(a);
    // La préparation, puis un peu de jeu avant le premier gel.
    if (!STICK) await a.waitForFunction(() => (window as any).__heist.scene().phase === 1, null, { timeout: 60_000 });
    const from = Date.now() + 5000;
    const plan = FREEZES.map(([ms, how], k) => ({ at: from + k * SPACE, ms, how }));
    writeFileSync(file("gels"), plan.map((f) => `${f.at}:${f.ms}:${f.how}`).join("\n"));
    await sleep(plan.at(-1)!.at + SPACE - Date.now());
    writeFileSync(file("hote.json"), JSON.stringify({ plan, ...(await collect(a)) }));
    writeFileSync(file("fin"), "");
    await wait("invite.json");
    log("partie jouée");
  }, { env: { TRIPOT_HOST: "0.0.0.0", TRIPOT_ALLOW_INSECURE_PUBLIC: "1" } });
  process.exit();
} else if (role === "invite") {
  // Derrière le routeur : un seul navigateur, qui ne sait rien des gels.
  const browser = await launchBrowser({ args: ["--no-sandbox"] });
  const page = await (await browser.newContext()).newPage();
  page.on("pageerror", (e) => console.error("invité :", e.message));
  await page.addInitScript("globalThis.__name ??= (f) => f");
  await page.addInitScript(() => {
    const Real = window.WebSocket;
    const closes: number[] = ((window as any).__closes = []);
    window.WebSocket = class extends Real {
      constructor(url: string | URL) {
        super(url);
        this.addEventListener("close", (e) => closes.push(e.code));
      }
    };
  });
  await installBlinds(page);
  await page.goto(await wait("porte"));
  await page.fill("#pseudo", "Bob");
  await page.fill("#mot-de-passe", PASSWORD);
  await page.keyboard.press("Enter");
  await page.locator("button:has-text('prêt')").first().waitFor({ timeout: 30_000 });
  await click(page, "button:has-text('prêt')");
  writeFileSync(file("pret"), "");
  await inGame(page);
  await drive(page);
  await watch(page);
  writeFileSync(file("joue"), "");
  await wait("fin");
  writeFileSync(file("invite.json"), JSON.stringify(await collect(page)));
  await browser.close();
  // Le routeur s'arrête avec nous : on laisse l'hôte finir.
  await sleep(4000);
  process.exit(0);
} else {
  const rtt = Number(role ?? rttArg ?? 200);
  const work = mkdtempSync(join(tmpdir(), "partie-"));
  const me = [process.execPath, "--import", "tsx", "scripts/gel/partie.ts"];
  const code = await new Promise<number>((ok) => {
    const child = spawn("unshare", ["-Urn", "python3", "-I", "scripts/gel/routeur.py", String(rtt), `@${join(work, "gels")}`, "-", join(work, "hote.log"), "--", ...me, "hote", work, "--", ...me, "invite", work], { stdio: "inherit", env: { ...process.env, GEL_JEU: STICK ? "stick" : "heist" } });
    child.on("close", (c) => ok(c ?? 1));
  });
  if (code || !existsSync(join(work, "invite.json"))) {
    console.error(readFileSync(join(work, "hote.log"), "utf8").slice(-3000));
    process.exit(1);
  }
  const FEW = 25;
  /** Trois fois la course, en un tick ; au-delà, une porte ; immobile ; et une vraie course en six relevés. */
  const [BOND, PORTE, FIXE, COURSE] = STICK ? [24, 300, 0.4, 24] : [0.25, 15, 0.005, 0.25];
  const unit = STICK ? "px" : "m";
  const digits = STICK ? 0 : 2;
  type Notes = { plan: { at: number; ms: number; how: string }[]; suivi: Sample[]; corrections: number[]; closes: number[] };
  const host = JSON.parse(readFileSync(join(work, "hote.json"), "utf8")) as Notes;
  const guest = JSON.parse(readFileSync(join(work, "invite.json"), "utf8")) as Notes;
  const pace = (l: Sample[]) => (l.length / ((l.at(-1)?.t ?? 1) - (l[0]?.t ?? 0))) * 1000;
  const [pg, ph] = [pace(guest.suivi), pace(host.suivi)];
  console.log(`cadence des relevés : invité ${pg.toFixed(0)}/s, hôte ${ph.toFixed(0)}/s`);
  if (Math.min(pg, ph) < FEW) throw new Error("machine trop chargée : ce relevé ne vaut rien");
  /** Bonds (plus de trois fois la course), le plus grand, et temps où l'autre reste figé alors que son propre écran le voit courir. */
  const read = (l: Sample[], who: "me" | "foe", other: Sample[], from: number, to: number) => {
    const w = l.filter((s) => s.t >= from && s.t < to);
    let [jumps, worst, frozen] = [0, 0, 0];
    let j = 0;
    w.forEach((s, i) => {
      const p = w[i - 1];
      const st = who === "me" ? "st" : "fst";
      // Tomber ou revenir en jeu : ce bond-là est voulu.
      if (!p || !s[who] || !p[who] || s.t - p.t > 60 || w.slice(Math.max(0, i - 6), i + 7).some((x) => x[st] === St.Down)) return;
      const hop = Math.hypot(s[who]![0] - p[who]![0], s[who]![1] - p[who]![1]);
      const ticks = Math.max(1, (s.t - p.t) / 16.7);
      if (hop > BOND * ticks && hop < PORTE) jumps++, (worst = Math.max(worst, hop));
      while (j + 1 < other.length && other[j + 1]!.t <= s.t) j++;
      const [q, r] = [other[Math.max(0, j - 6)], other[j]];
      if (who === "foe" && hop < FIXE && q?.me && r?.me && Math.hypot(r.me[0] - q.me[0], r.me[1] - q.me[1]) > COURSE) frozen += s.t - p.t;
    });
    return { jumps, worst, frozen };
  };
  const f = (v: number, d = 0, w = 7) => v.toFixed(d).replace(".", ",").padStart(w);
  console.log(`${STICK ? "TheStick" : "TheHeist"}, deux Chromium, TCP réel, aller-retour ${rtt} ms, l'invité gèle`);
  console.log("gel                | invité : bonds de soi, le plus grand | l'autre : figé   bonds   plus grand | chez l'hôte, l'invité : bonds   plus grand");
  const sum = { a: 0, b: 0, c: 0, d: 0 };
  for (const { at, ms, how } of host.plan) {
    const [a, b, c] = [read(guest.suivi, "me", [], at, at + ms + 2500), read(guest.suivi, "foe", host.suivi, at, at + ms + 2500), read(host.suivi, "foe", [], at, at + ms + 2500)];
    (sum.a += a.jumps), (sum.b += b.jumps), (sum.c += c.jumps), (sum.d += b.frozen);
    console.log(`${how.padEnd(8)} ${f(ms, 0, 5)} ms  |${f(a.jumps, 0, 23)} ${f(a.worst, digits, 10)} ${unit} |${f(b.frozen, 0, 13)} ms ${f(b.jumps)} ${f(b.worst, digits, 10)} ${unit} |${f(c.jumps, 0, 28)} ${f(c.worst, digits, 10)} ${unit}`);
  }
  console.log(`en tout : soi ${sum.a}, l'autre ${sum.b} (figé ${f(sum.d, 0, 0)} ms), chez l'hôte ${sum.c} ; connexions fermées : ${guest.closes.join(", ") || "aucune"} ; images notées ${guest.suivi.length} et ${host.suivi.length}`);
  rmSync(work, { recursive: true, force: true });
}
