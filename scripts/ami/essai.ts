/*
 * TheStick ou TheHeist porté par un joueur, dans de vrais navigateurs derrière de vraies box simulées (voir banc.ts).
 *   pnpm build && pnpm exec tsx scripts/ami/essai.ts <scénario> [aller-retour vers le serveur, ms] [pertes, %] [stick|heist]
 *   depart      Bob porte, on relève sa charge et les pings
 *   coupure     son navigateur est tué net ; « deux » : puis celui du suivant
 *   cable       son câble est débranché cinq secondes, puis il revient
 *   main        l'hôte change de porteur en pleine partie, puis revient au serveur
 *   symetrique  deux box qui ne laissent pas passer de liaison directe
 *   eteint      l'option du site est éteinte : rien n'est chargé, rien n'est appelé
 */
import { pilotFight } from "../lib/bots.mjs";
import { click, closeMenu, menu, setToLimit } from "../lib/harness.mjs";
import { autopilot } from "../theheist/pilote.ts";
import { accept, choose, inside, readyAll, settled, sleep, withFriends, workerShare, type Bench, type Friend } from "./banc.ts";

await inside(import.meta.url);

/* eslint-disable @typescript-eslint/no-explicit-any */
const [scenario = "depart", rttArg = "300", lossArg = "0", jeu = "stick"] = process.argv.slice(2);
const HEIST = jeu === "heist";
const RTT = Number(rttArg);
const LOSS = Number(lossArg) / 100;
const NAMES = ["Ana", "Bob", "Cléo", "Dan"];
/** Bob, Cléo et Dan sont voisins ; Ana, qui mène la salle, vit à côté du serveur. */
const near = Math.min(20, RTT);
const must = (ok: unknown, what: string): void => {
  if (!ok) throw new Error(what);
};

/** `tick` : celui du dernier instantané reçu. */
interface Sample { t: number; term: number; by: string; tick: number; x: number; y: number }
/** Relevé, 60 fois par seconde : qui porte, l'heure du monde, où je suis. */
const watch = (f: Friend) =>
  f.page.evaluate(() => {
    const w = window as any;
    const list: unknown[] = (w.__suivi = []);
    setInterval(() => {
      const d = w.__porteur?.();
      const tick = w.__heist ? w.__heist.net()?.lastTick : w.__thestick?.heard();
      const me = (w.__heist ?? w.__thestick)?.local();
      if (tick && d) list.push({ t: Date.now(), term: d.term, by: d.by, tick, x: me?.x ?? 0, y: me?.y ?? 0 });
    }, 1000 / 60);
  });
const samples = (f: Friend) => f.page.evaluate(() => (window as any).__suivi as Sample[]);
const debug = (f: Friend) => f.page.evaluate(() => (window as any).__porteur?.() ?? null) as Promise<{ term: number; by: string; mine: number; links: [string, number][]; load: { busy: number; up: number; ticks: number } | null; quiet: number; refused: number } | null>;
const inGame = async (f: Friend): Promise<void> => {
  const ok = await f.page.waitForFunction(() => !!(window as any).__thestick?.local() || (!!(window as any).__heist?.scene() && !!(window as any).__heist.local()), null, { timeout: 60_000 }).catch(() => null);
  if (ok) return;
  const seen = await f.page.evaluate(() => {
    const w = window as any;
    return JSON.stringify({ d: { ...w.__porteur?.(), view: undefined }, heist: w.__heist && { scene: !!w.__heist.scene(), local: !!w.__heist.local(), net: !!w.__heist.net(), tick: w.__heist.net()?.lastTick }, text: document.body.innerText.slice(0, 500) });
  });
  throw new Error(`${f.name} n'est pas en jeu : ${seen}`);
};

/** Une longue partie : la mesure ne tombe pas sur un changement de manche. */
async function setUp({ friends }: Bench, who: string | null): Promise<void> {
  const [host] = friends as [Friend];
  for (const name of HEIST ? ["Durée d'une manche"] : ["Manches à gagner", "Durée d'une manche, au plus", "Vies par manche"]) await setToLimit(host.page, name, "plus");
  await click(host.page, HEIST ? '.seg:text-is("Casino")' : '.seg:has-text("La Grande Roue")');
  if (!who) return;
  const at = Date.now();
  await choose(host, who);
  if (HEIST) {
    await host.page.locator(".modal-card", { hasText: "où est tout le monde" }).waitFor();
    await click(host.page, ".modal-card .btn.danger");
  }
  await Promise.all(friends.map((f) => accept(f)));
  await settled(host, who);
  console.log(`${who} validé en ${Date.now() - at} ms ; pings vus par l'hôte : ${await host.page.locator(".host-table").innerText().then((t) => t.replace(/\s+/g, " "))}`);
}
async function play({ friends }: Bench): Promise<void> {
  await readyAll(friends);
  await friends[0]!.page.locator("button:has-text('Lancer la partie'):not([disabled])").waitFor();
  await click(friends[0]!.page, "button:has-text('Lancer la partie')");
  await Promise.all(friends.map(inGame));
  await Promise.all(friends.map((f) => (HEIST ? f.page.evaluate(autopilot) : pilotFight(f.page))));
  await Promise.all(friends.map(watch));
}
/** Le passage de main, vu de chaque joueur : temps sans image neuve, et temps de jeu perdu. */
async function handover(left: Friend[], from: number, label: string, b: Bench): Promise<void> {
  const decided = b.journal().find((l) => l.text.includes(`passage ${from + 1},`))?.at ?? 0;
  const lines: string[] = [];
  for (const f of left) {
    const list = await samples(f);
    const k = list.findIndex((s) => s.term > from);
    must(k > 0, `${f.name} n'a pas vu le passage ${from + 1}`);
    // Le plus long moment sans image neuve autour du passage : ce qui était en route au moment de changer arrive encore.
    const before = list.find((s) => s.term === from)!.t + (from > 1 ? 1500 : 0);
    const news = list.filter((s, i) => s.t > before && Math.abs(s.t - list[k]!.t) < 8000 && s.tick !== list[i - 1]?.tick);
    let [still, again] = [news[0]!, news[0]!];
    news.forEach((s, i) => i && s.t - news[i - 1]!.t > again.t - still.t && ([still, again] = [news[i - 1]!, s]));
    must(again.t > still.t, `${f.name} : la partie n'est pas repartie`);
    if (!lines.length) label += `, tranchée par le serveur en ${decided - still.t} ms`;
    // Il repart de deux pas après sa copie.
    lines.push(`${f.name} ${again.t - still.t} ms d'arrêt, ${Math.max(0, ((still.tick - again.tick + 2) / 60) * 1000).toFixed(0)} ms de jeu perdues`);
  }
  console.log(`${label} : ${lines.join(" ; ")}`);
  if (process.env.AMI_DETAIL) {
    for (const f of left) {
      const notes = await f.page.evaluate(() => (window as any).__porteur()?.notes ?? []) as { at: number; what: string }[];
      const t0 = decided || notes.at(-1)?.at || 0;
      console.log(`  ${f.name} : ${notes.filter((n) => Math.abs(n.at - t0) < 4000).map((n) => `${n.at - t0} ${n.what}`).join(" | ")}`);
    }
  }
}

await withFriends(
  {
    names: NAMES,
    game: HEIST ? "theheist" : "thestick",
    server: (n) => (n === "Ana" ? Math.min(10, RTT) : RTT),
    between: (a, b) => (a === "Ana" || b === "Ana" ? RTT : near),
    loss: LOSS,
    box: (n) => (scenario === "symetrique" && (n === "Bob" || n === "Dan") ? "symetrique" : "cone"),
    carry: scenario !== "eteint",
  },
  async (b) => {
    const { friends } = b;
    const [ana, bob, cleo, dan] = friends as [Friend, Friend, Friend, Friend];
    console.log(`${scenario} : serveur à ${RTT} ms de Bob, Cléo et Dan, eux à ${near} ms entre eux, ${LOSS * 100} % de pertes`);
    must(b.stun() === 0, "un serveur STUN a été appelé avant tout accord");
    if (scenario === "eteint") {
      must((await ana.page.locator(".host-table .host-row").count()) === 1, "un joueur peut être choisi alors que l'option est éteinte");
      await setUp(b, null);
      await play(b).catch(() => {});
      await sleep(3000);
      const loaded = await bob.page.evaluate(() => performance.getEntriesByType("resource").map((r) => r.name).filter((n) => /carrier/.test(n)));
      must(!loaded.length, `chargé pour rien : ${loaded}`);
      must(b.stun() === 0, "un serveur STUN a été appelé");
      return console.log("option éteinte : rien de chargé, rien d'appelé");
    }
    if (scenario === "symetrique") {
      await choose(ana, "Bob");
      await Promise.all(friends.map((f) => accept(f)));
      await ana.page.locator(".carrier-status", { hasText: "ne passe pas" }).waitFor({ timeout: 40_000 });
      console.log(await ana.page.locator(".carrier-status").innerText());
      await play(b).catch(() => {});
      await ana.page.locator(".stick").waitFor();
      return console.log("la partie s'est lancée sur le serveur");
    }
    await setUp(b, "Bob");
    await play(b);
    must((await debug(cleo))?.by, "personne ne porte la partie");
    await sleep(6000);
    const share = await workerShare(bob);
    const load = (await debug(bob))!.load;
    console.log(`Bob porte : ${(share * 100).toFixed(1)} % d'un cœur (${((load?.busy ?? 0) * 100).toFixed(1)} % vus de la page), ${((load?.up ?? 0) / 1000).toFixed(1)} ko/s montants ; pings affichés ${await menu(ana.page, "Salle").then(() => ana.page.locator(".host-table").innerText()).then(async (t) => (await closeMenu(ana.page), t.replace(/\s+/g, " ")))}`);
    if (scenario === "coupure" || scenario === "deux") {
      const { term } = (await debug(cleo))!;
      process.kill(bob.pid(), "SIGKILL");
      const left = [ana, cleo, dan];
      await cleo.page.waitForFunction((t) => (window as any).__porteur().term > t, term, { timeout: 20_000 });
      await sleep(3000);
      await handover(left, term, "coupure sèche", b);
      if (scenario === "deux") {
        const mine = await Promise.all(left.map(async (f) => !!(await debug(f))!.mine));
        const second = left[mine.indexOf(true)];
        must(second, "aucun joueur n'a pris la suite");
        process.kill(second!.pid(), "SIGKILL");
        const rest = left.filter((f) => f !== second);
        await rest[0]!.page.waitForFunction((t) => (window as any).__porteur().term > t, term + 1, { timeout: 20_000 });
        await sleep(3000);
        await handover(rest, term + 1, `puis ${second!.name}, qui avait pris la suite`, b);
      }
    }
    if (scenario === "cable") {
      const { term } = (await debug(cleo))!;
      bob.unplug(5000);
      await cleo.page.waitForFunction((t) => (window as any).__porteur().term > t, term, { timeout: 20_000 });
      await sleep(3000);
      await handover([ana, cleo, dan], term, "câble débranché", b);
      // Il revient : le même onglet, qui croyait encore porter.
      const now = (await debug(cleo))!;
      const back = Date.now();
      await bob.page.waitForFunction((t) => (window as any).__porteur().term === t && !(window as any).__porteur().mine && (window as any).__porteur().quiet === 0, now.term, { timeout: 40_000 });
      await sleep(3000);
      const calm: number[] = [];
      for (let k = 0; k < 20; k++) calm.push((await debug(bob))!.quiet), await sleep(200);
      if (calm.some(Boolean)) console.log(`silences vus par Bob après son retour, toutes les 0,2 s : ${calm.join("")}`);
      const [mine, theirs] = [await samples(bob), await samples(cleo)];
      const gap = Math.abs(mine.at(-1)!.tick - theirs.at(-1)!.tick);
      must((await debug(cleo))!.term === now.term, "son retour a fait changer la partie de main");
      must(gap < 30 + (RTT / 1000) * 60, `Bob est revenu dans une autre partie (${gap} pas d'écart)`);
      console.log(`Bob revient ${Date.now() - back - 3000} ms après le relevé et joue avec les autres, ${gap} pas d'écart`);
    }
    if (scenario === "main") {
      for (const who of ["Cléo", "Serveur"]) {
        const { term } = (await debug(dan))!;
        await menu(ana.page, "Salle");
        await choose(ana, who);
        if (HEIST && who === "Cléo") await click(ana.page, ".modal-card .btn.danger");
        await dan.page.waitForFunction((t) => (window as any).__porteur().term > t, term, { timeout: 30_000 });
        await closeMenu(ana.page);
        await sleep(3000);
        await handover(friends, term, `l'hôte passe la partie à ${who === "Cléo" ? who : "son serveur"}`, b);
      }
    }
    const last = await Promise.all((["coupure", "deux"].includes(scenario) ? friends.filter((f) => f !== bob) : friends).map(async (f) => debug(f).catch(() => null)));
    console.log(`refusés : ${last.map((d) => d?.refused ?? "-").join(" ")} ; silence : ${last.map((d) => d?.quiet ?? "-").join(" ")}`);
  },
);
process.exit(0);
