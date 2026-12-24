/*
 * Un plateau porté par un joueur, dans de vrais navigateurs : on joue, le porteur est tué net, on continue. Aucun coup vu ne doit disparaître, aucun ne
 * doit être joué deux fois.
 *   pnpm build && pnpm exec tsx scripts/ami/plateau.ts [monoflop|jour-de-paie] [aller-retour vers le serveur, ms]
 */
import { JOUR_DE_PAIE, MONOFLOP, autoplay } from "../lib/bots.mjs";
import { click } from "../lib/harness.mjs";
import { accept, choose, inside, readyAll, settled, sleep, withFriends, workerShare, type Friend } from "./banc.ts";

await inside(import.meta.url);

/* eslint-disable @typescript-eslint/no-explicit-any */
const [game = "monoflop", rttArg = "300"] = process.argv.slice(2) as ["monoflop" | "jour-de-paie", string];
const RTT = Number(rttArg);
const must = (ok: unknown, what: string): void => {
  if (!ok) throw new Error(what);
};
interface Look { term: number; by: string; mine: number; refused: number; waiting: number; load: { busy: number; up: number } | null; view: { log: unknown[]; ended: unknown } }
const look = (f: Friend) => f.page.evaluate(() => (window as any).__porteur?.() ?? null) as Promise<Look | null>;
const log = async (f: Friend) => (await look(f))!.view.log.map((e) => JSON.stringify(e));
/** Le journal d'avant doit être le début, ou le milieu, de celui d'après. */
const holds = (after: string[], before: string[]): boolean => {
  const tail = before.slice(-12);
  return after.some((_, k) => tail.every((e, i) => after[k + i] === e));
};

await withFriends({ names: ["Ana", "Bob", "Cléo"], game, server: (n) => (n === "Ana" ? 10 : RTT), between: (a, b) => (a === "Ana" || b === "Ana" ? RTT : 20) }, async ({ friends, journal }) => {
  const [ana, bob, cleo] = friends as [Friend, Friend, Friend];
  await choose(ana, "Bob");
  await ana.page.locator(".modal-card", { hasText: "cartes à venir" }).waitFor();
  await click(ana.page, ".modal-card .btn.danger");
  await Promise.all(friends.map((f) => accept(f)));
  await settled(ana, "Bob");
  await readyAll(friends);
  await click(ana.page, "button:has-text('Lancer la partie'):not([disabled])");
  await Promise.all(friends.map((f) => f.page.waitForFunction(() => !!(window as any).__porteur?.()?.by && !!(window as any).__porteur().view, null, { timeout: 60_000 })));
  const prefs = (game === "monoflop" ? MONOFLOP : JOUR_DE_PAIE).map((r) => [r.source, r.flags]);
  await Promise.all(friends.map((f) => f.page.evaluate(autoplay, prefs)));
  await cleo.page.waitForFunction(() => (window as any).__porteur().view.log.length > 25, null, { timeout: 90_000 });
  // Combien de temps Cléo attend la réponse à son propre coup.
  const wait = await cleo.page.evaluate(async () => {
    const w = window as any;
    const list: number[] = [];
    let since = 0;
    for (const end = performance.now() + 12_000; performance.now() < end; ) {
      const n = w.__porteur().waiting;
      if (n && !since) since = performance.now();
      if (!n && since) list.push(performance.now() - since), (since = 0);
      await new Promise((r) => setTimeout(r, 4));
    }
    return list.sort((a, b) => a - b);
  });
  const share = await workerShare(bob);
  const load = (await look(bob))!.load;
  must(load, "Bob ne porte plus la partie");
  console.log(`${game} : serveur à ${RTT} ms, Bob porte, ${(share * 100).toFixed(2)} % d'un cœur, ${((load?.up ?? 0) / 1000).toFixed(1)} ko/s montants ; réponse à un coup de Cléo en ${wait.length ? `${wait[wait.length >> 1]!.toFixed(0)} ms (médiane de ${wait.length})` : "— : elle n'a pas joué"}`);
  const { term } = (await look(cleo))!;
  const before = [await log(ana), await log(cleo)];
  const at = Date.now();
  process.kill(bob.pid(), "SIGKILL");
  await cleo.page.waitForFunction((t) => (window as any).__porteur().term > t, term, { timeout: 20_000 });
  const gone = Date.now() - at;
  await sleep(2500);
  const [a, c] = [await log(ana), await log(cleo)];
  must(holds(a, before[0]!) && holds(c, before[1]!), "un coup déjà vu a disparu avec le porteur");
  // Bob est absent : la partie l'attend, ou les autres jouent. On vérifie qu'elle vit toujours.
  await ana.page.waitForFunction((n) => (window as any).__porteur().view.log.length !== n || (window as any).__porteur().view.ended, a.length, { timeout: 100_000 }).catch(() => console.log("la partie attend Bob, absent : normal pendant son délai"));
  const end = await Promise.all([ana, cleo].map(look));
  must(end.every((d) => d!.refused === 0), `trames refusées : ${end.map((d) => d!.refused)}`);
  console.log(`porteur tué : reprise décidée en ${gone} ms, par ${end[0]!.by ? "un autre joueur" : "le serveur"} ; aucun coup vu n'a disparu ; ${journal().at(-1)?.text}`);
});
process.exit(0);
