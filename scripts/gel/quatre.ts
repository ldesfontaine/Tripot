/*
 * Une vraie partie de TheHeist (ou de TheStick) à quatre navigateurs : l'hôte à côté du serveur, trois invités derrière routeur.py, chacun par sa
 * propre adresse. On gèle un joueur à la fois, puis deux ensemble, et l'on relève ce que chacun des quatre écrans montre.
 *   pnpm build && pnpm antilag:quatre [aller-retour ms] [heist|stick]
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { St } from "../../packages/shared/src/games/theheist/body.ts";
import { pilotFight } from "../lib/bots.mjs";
import { PASSWORD, click, createRoom, launchBrowser, setToLimit, start, withTripot } from "../lib/harness.mjs";
import { installBlinds } from "../lib/tape.mjs";
import { autopilot } from "../theheist/pilote.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const [role, dir = ""] = process.argv.slice(2);
const STICK = process.env.GEL_JEU ? process.env.GEL_JEU === "stick" : dir === "stick";
const GUESTS = [{ name: "Bob", at: 11 }, { name: "Cléo", at: 12 }, { name: "Dan", at: 13 }];
/** Qui gèle, combien de temps, et comment. */
const FREEZES: { who: number[]; ms: number; how: "retenir" | "perdre" }[] = [
  { who: [0], ms: 1000, how: "retenir" },
  { who: [1], ms: 1000, how: "perdre" },
  { who: [2], ms: 2000, how: "retenir" },
  { who: [0, 1], ms: 1000, how: "retenir" },
  { who: [1, 2], ms: 1500, how: "perdre" },
];
const SPACE = 8000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Une image : l'heure, et chaque acteur visible avec son état. */
interface Sample { t: number; slot: number; list: [slot: number, x: number, y: number, st: number][] }
const watch = (page: Page) =>
  page.evaluate(() => {
    const w = window as any;
    const list: unknown[] = (w.__suivi = []);
    if (w.__thestick)
      return void setInterval(() => {
        // Projeté, mort ou tout juste revenu : ses bonds sont voulus, comme une chute dans TheHeist (4).
        const s = w.__thestick.fighters();
        if (s.length) list.push({ t: Date.now(), slot: w.__thestick.slot(), list: s.map((o: any) => [o.slot, o.x, o.y, o.act >= 3 || o.inv > 0 ? 4 : 0]) });
      }, 1000 / 60);
    setInterval(() => {
      const h = w.__heist;
      const s = h?.net()?.scene(performance.now(), 1);
      if (s?.phase === 1) list.push({ t: Date.now(), slot: h.slot(), list: s.actors.filter((a: any) => a.vis > 0.5).map((a: any) => [a.slot, a.x, a.y, a.st]) });
    }, 1000 / 60);
  });
const inGame = (p: Page) => p.waitForFunction(() => !!(window as any).__thestick?.local() || (!!(window as any).__heist?.scene() && !!(window as any).__heist.local()), null, { timeout: 90_000 });
const drive = (p: Page) => (STICK ? pilotFight(p) : p.evaluate(autopilot));
const collect = (p: Page) => p.evaluate(() => ({ suivi: (window as any).__suivi, closes: (window as any).__closes ?? [] }));
const file = (name: string) => join(dir, name);
const wait = async (name: string) => {
  for (let k = 0; !existsSync(file(name)); k++) {
    if (k > 1500) throw new Error(`rien reçu : ${name}`);
    await sleep(100);
  }
  await sleep(50);
  return readFileSync(file(name), "utf8");
};

if (role === "hote") {
  process.exitCode = await withTripot("gel:quatre", async ({ join: enter, invite, hostLink, base, log }) => {
    const a = await enter("Ana", hostLink, { query: "debug&fast", before: installBlinds });
    const salon = await createRoom(a, STICK ? "thestick" : "theheist");
    if (STICK) for (const name of ["Manches à gagner", "Durée d'une manche, au plus", "Vies par manche"]) await setToLimit(a, name, "plus");
    await click(a, STICK ? '.seg:has-text("La Grande Roue")' : '.seg:text-is("Rue")');
    for (const g of GUESTS) {
      const door = await invite(g.name);
      writeFileSync(file(`porte${g.at}`), door.replace(`${base}/`, `${base}/?debug&fast`).replace("127.0.0.1", `10.9.0.${g.at}`) + `&${/#(salon=[\w-]+)/.exec(salon)![1]}`);
    }
    await wait("pret");
    await start(a);
    await inGame(a);
    await wait("joue");
    await drive(a);
    await watch(a);
    if (!STICK) await a.waitForFunction(() => (window as any).__heist.scene().phase === 1, null, { timeout: 90_000 });
    const from = Date.now() + 5000;
    const plan = FREEZES.map((f, k) => ({ ...f, at: from + k * SPACE }));
    writeFileSync(file("gels"), plan.flatMap((f) => f.who.map((g) => `${f.at}:${f.ms}:${f.how}:${GUESTS[g]!.at}`)).join("\n"));
    await sleep(plan.at(-1)!.at + SPACE - Date.now());
    writeFileSync(file("hote.json"), JSON.stringify({ plan, ...(await collect(a)) }));
    writeFileSync(file("fin"), "");
    await wait("invites.json");
    log("partie à quatre jouée");
  }, { env: { TRIPOT_HOST: "0.0.0.0", TRIPOT_ALLOW_INSECURE_PUBLIC: "1" } });
  process.exit();
} else if (role === "invites") {
  const browser = await launchBrowser({ args: ["--no-sandbox"] });
  const pages: Page[] = [];
  for (const g of GUESTS) {
    const page = await (await browser.newContext()).newPage();
    page.on("pageerror", (e) => console.error(`${g.name} :`, e.message));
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
    await page.goto(await wait(`porte${g.at}`));
    await page.fill("#pseudo", g.name);
    await page.fill("#mot-de-passe", PASSWORD);
    await page.keyboard.press("Enter");
    await page.locator("button:has-text('prêt')").first().waitFor({ timeout: 60_000 });
    await click(page, "button:has-text('prêt')");
    pages.push(page);
  }
  writeFileSync(file("pret"), "");
  await Promise.all(pages.map(inGame));
  await Promise.all(pages.map(drive));
  await Promise.all(pages.map(watch));
  writeFileSync(file("joue"), "");
  await wait("fin");
  writeFileSync(file("invites.json"), JSON.stringify(await Promise.all(pages.map(collect))));
  await browser.close();
  await sleep(4000);
  process.exit(0);
} else {
  const rtt = Number(role ?? 200);
  const work = mkdtempSync(join(tmpdir(), "quatre-"));
  const me = [process.execPath, "--import", "tsx", "scripts/gel/quatre.ts"];
  const code = await new Promise<number>((ok) =>
    spawn("unshare", ["-Urn", "python3", "-I", "scripts/gel/routeur.py", String(rtt), `@${join(work, "gels")}`, "-", join(work, "hote.log"), "--", ...me, "hote", work, "--", ...me, "invites", work], { stdio: "inherit", env: { ...process.env, GEL_JEU: STICK ? "stick" : "heist" } }).on("close", (c) => ok(c ?? 1)),
  );
  if (code || !existsSync(join(work, "invites.json"))) {
    console.error(readFileSync(join(work, "hote.log"), "utf8").slice(-3000));
    process.exit(1);
  }
  type Notes = { suivi: Sample[]; closes: number[] };
  const host = JSON.parse(readFileSync(join(work, "hote.json"), "utf8")) as Notes & { plan: ((typeof FREEZES)[0] & { at: number })[] };
  const guests = JSON.parse(readFileSync(join(work, "invites.json"), "utf8")) as Notes[];
  const all = [host, ...guests];
  const names = ["Ana", ...GUESTS.map((g) => g.name)];
  const slots = all.map((n) => n.suivi[0]?.slot ?? -1);
  const rate = Math.min(...all.map((n) => (n.suivi.length / ((n.suivi.at(-1)?.t ?? 1) - (n.suivi[0]?.t ?? 0))) * 1000));
  /** Trois fois la course, en un tick ; au-delà, une porte ou un retour en jeu. */
  const [BOND, PORTE] = STICK ? [24, 300] : [0.25, 15];
  if (all.some((n) => n.suivi.some((s) => s.list.some((x) => x[1] === null || x[2] === null)))) throw new Error("une position n'est pas un nombre");
  console.log(`${STICK ? "TheStick" : "TheHeist"} à quatre navigateurs, TCP réel, aller-retour ${rtt} ms, places ${slots.join(" ")}, ${rate.toFixed(0)} relevés/s au moins`);
  if (rate < 25) throw new Error("machine trop chargée : ce relevé ne vaut rien");
  /** Bonds d'un acteur sur l'écran de quelqu'un : plus de trois fois la course en une image, hors chute et retour en jeu. */
  const jumps = (notes: Notes, slot: number, from: number, to: number) => {
    const w = notes.suivi.filter((s) => s.t >= from && s.t < to).map((s) => ({ t: s.t, a: s.list.find((x) => x[0] === slot) }));
    let [n, worst, shown] = [0, 0, 0];
    w.forEach((s, i) => {
      const p = w[i - 1];
      if (s.a) shown++;
      if (!s.a || !p?.a || s.t - p.t > 60 || w.slice(Math.max(0, i - 6), i + 7).some((x) => x.a?.[3] === St.Down)) return;
      const hop = Math.hypot(s.a[1] - p.a[1], s.a[2] - p.a[2]);
      if (hop > BOND * Math.max(1, (s.t - p.t) / 16.7) && hop < PORTE) n++, (worst = Math.max(worst, hop));
    });
    return { n, worst, shown };
  };
  let bad = 0;
  console.log("gelé          panne            | soi : bonds | chez les trois autres : bonds, le plus grand, images où on le voit | les non gelés entre eux : bonds");
  for (const f of host.plan) {
    const [from, to] = [f.at, f.at + f.ms + 3000];
    const frozen = f.who.map((g) => g + 1);
    for (const k of frozen) {
      const own = jumps(all[k]!, slots[k]!, from, to);
      const seen = all.flatMap((n, i) => (i === k ? [] : [jumps(n, slots[k]!, from, to)]));
      const calm = all.flatMap((n, i) => (frozen.includes(i) ? [] : slots.filter((_, j) => j !== i && !frozen.includes(j)).map((s) => jumps(n, s, from, to).n)));
      const others = seen.reduce((s, x) => s + x.n, 0);
      bad += own.n + others;
      console.log(`${names[k]!.padEnd(6)}${frozen.length > 1 ? "(à deux)" : "        "} ${f.how} ${String(f.ms).padStart(5)} ms |${String(own.n).padStart(12)} |${String(others).padStart(9)} ${Math.max(...seen.map((x) => x.worst)).toFixed(2).padStart(9)} ${STICK ? "px" : "m"} ${seen.map((x) => x.shown).join(" / ").padStart(22)} |${String(calm.reduce((a, b) => a + b, 0)).padStart(8)}`);
    }
  }
  console.log(`en tout ${bad} bonds sur ${host.plan.length} pannes ; connexions fermées : ${guests.flatMap((g) => g.closes).join(", ") || "aucune"}`);
  rmSync(work, { recursive: true, force: true });
}
