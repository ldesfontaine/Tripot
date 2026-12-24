/*
 * L'interface des plateaux, à trois tailles d'écran, de 2 à 6 joueurs aux noms de 16 lettres : rien ne
 * déborde ni ne se chevauche, ce qui sert est visible sans clic, le reste s'ouvre à la demande.
 *   pnpm build && pnpm e2e:interface [morceau du nom d'un cas]
 */
import type { Page } from "playwright-core";
import { TILES, JourDePaie as Jdp, regionTiles, type GameId, type JourDePaie, type MonoFlop } from "../packages/shared/src/index.ts";
import { menu, withTripot } from "./lib/harness.mjs";
import { faults } from "./lib/lisible.ts";
import { jourDePaieStep, monoflopStep } from "./lib/robots.ts";
import { beJoueur, playScene, writeScene, type Scene } from "./lib/stage.ts";
import { installBlinds } from "./lib/tape.mjs";

const NAMES = ["Maximilienne-Ana", "Bob", "Jean-Christophe2", "Wolfgang Mozart.", "Eve", "Frederic le Gran"];
const ME = NAMES[0]!;
/** Largeur, hauteur, taille du texte (Réglages). Le plus grand texte se juge au pire : six joueurs, le plus petit écran. */
const SIZES = [[1366, 768, 100], [1440, 900, 100], [1920, 1080, 100], [1366, 768, 125]] as const;
type State = MonoFlop.MState | JourDePaie.JState;

/** Une enchère dure vingt secondes, moins que l'ouverture d'un plateau sur une machine chargée : elle attend. */
const patient = (s: State): void => {
  if (s.stage.k === "auction" || s.stage.k === "lottery") s.stage.deadline += 600_000;
};

/** Première graine où la partie passe par cet état. */
function scene<S extends State>(game: GameId, n: number, step: Scene<S>["step"], until: (s: S, me: string) => boolean, settings: object = {}): (dir: string) => unknown {
  return (dir) => {
    for (let seed = 1; seed < 80; seed++) {
      const mine = (s: S) => s.players.find((p) => p.name === ME)!.id;
      const sc: Scene<S> = { game, names: NAMES.slice(0, n), seed, settings: { idleSec: 0, ...settings }, step, until: (s) => !!s.ended || until(s, mine(s)), prep: patient };
      if (!playScene(sc).state.ended) return writeScene(dir, sc);
    }
    throw new Error("aucune graine ne mène à cet état");
  };
}
const mono = (n: number, until: (s: MonoFlop.MState, me: string) => boolean) => scene<MonoFlop.MState>("monoflop", n, monoflopStep, until);
const jdp = (n: number, until: (s: JourDePaie.JState, me: string) => boolean, settings: object = {}) => scene<JourDePaie.JState>("jour-de-paie", n, jourDePaieStep, until, settings);
/** Les robots sont rarement à court : on les y amène, des prêts, des factures et rien en caisse, puis ils lancent le dé. */
const cornered = (n: number, then: (s: JourDePaie.JState, mine: string) => JourDePaie.JState) => (dir: string) =>
  writeScene<JourDePaie.JState>(dir, {
    game: "jour-de-paie", names: NAMES.slice(0, n), seed: 3, settings: { idleSec: 0, months: 6 }, step: jourDePaieStep, until: (s) => s.stage.k === "roll",
    prep: (s) => {
      Object.assign(s, then(s, s.players.find((p) => p.name === ME)!.id));
      patient(s);
    },
  });
const owing = (s: JourDePaie.JState, who: string): JourDePaie.JState => {
  const p = s.players.find((x) => x.id === who)!;
  Object.assign(p, { cash: 0, savings: 0, pos: 30, month: 3, loans: [1, 1, 1], deals: s.decks.affaires.splice(0, 3), mail: s.decks.courrier.splice(0, 20) });
  s.turn = s.players.indexOf(p);
  s.stage = { k: "roll" };
  const r = Jdp.applyMove(s, who, { k: "roll" }, { rng: () => 0, now: Date.now() });
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const short = (n: number) =>
  cornered(n, (s, who) => {
    const r = Jdp.applyMove(owing(s, who), who, { k: "end" }, { rng: () => 0, now: Date.now() });
    if (!r.ok) throw new Error(r.error);
    return r.state;
  });
const auctioned = (n: number) =>
  cornered(n, (s, mine) => {
    const seller = s.players.find((p) => p.id !== mine)!.id;
    for (const p of s.players) p.cash = 3000;
    const r = Jdp.applyMove(owing(s, seller), seller, { k: "auction", item: "deal", index: 0 }, { rng: () => 0, now: Date.now() });
    if (!r.ok) throw new Error(r.error);
    return r.state;
  });
const faultless = async (page: Page) => !(await faults(page)).length;
const turnOf = (s: State, me: string) => s.players[s.turn]!.id === me;

/** Un de mes terrains dont ce qui manque à la région est à un autre joueur. */
const wish = (s: MonoFlop.MState, me: string) =>
  s.tiles.findIndex((o, i) => o.owner === me && TILES[i]!.region !== undefined && regionTiles(TILES[i]!.region!).some((r) => s.tiles[r]!.owner && s.tiles[r]!.owner !== me)) + 1;

const visible = (page: Page, sel: string) => page.locator(sel).first().isVisible();
async function must(ok: boolean | Promise<boolean>, what: string): Promise<void> {
  if (!(await ok)) throw new Error(what);
}

/** Chaque cas : une scène, puis ce qu'on y vérifie. */
const CASES: Record<string, [(dir: string) => unknown, (page: Page) => Promise<void>]> = {
  "MonoFlop à 6, à moi": [
    mono(6, (s, me) => turnOf(s, me) && s.stage.k === "roll" && s.round > 14 && !s.players[s.turn]!.held),
    async (page) => {
      await must(visible(page, ".actions .primary"), "le lancer n'est pas visible");
      await must(!(await visible(page, ".journal-panel")) && !(await visible(page, ".dossier")), "le détail s'affiche sans qu'on le demande");
      // Survol : le dossier et l'échange sont là, sans clic de plus qu'avant.
      await page.hover('.seat:has(.pname:text-is("Bob")) .chip');
      await page.locator('.seat:has(.pname:text-is("Bob")) .propose').click({ timeout: 5000 });
      await must(visible(page, ".trade-grid"), "l'échange ne s'ouvre pas");
      await page.keyboard.press("Escape");
      await page.mouse.move(700, 500);
      // Clavier : le dossier s'ouvre aussi.
      await page.locator(".seat .chip").first().focus();
      await page.keyboard.press("Tab");
      await must(page.locator(".seat:has(:focus-visible) .dossier").first().isVisible(), "le clavier n'ouvre pas le dossier");
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      await menu(page, "Journal");
      await must(visible(page, ".journal-panel li"), "le journal ne s'ouvre pas");
      const open = await faults(page);
      if (open.length) throw new Error(`journal ouvert, ${open.join(" ; ")}`);
      await page.keyboard.press("Escape");
      await must(!(await visible(page, ".journal-panel")), "Échap ne ferme pas le journal");
    },
  ],
  "MonoFlop à 4, région incomplète": [
    mono(4, (s, me) => turnOf(s, me) && s.stage.k === "roll" && !!wish(s, me)),
    async (page) => {
      // Un de mes terrains dont la région tient à un voisin : la fiche dit ce qui manque, l'échange est à un clic.
      await page.hover(".seat.me .chip");
      await page.locator(".seat.me .estate", { hasText: / sur / }).first().waitFor({ state: "attached" });
      const n = await page.locator(".seat.me .estate").count();
      let found = false;
      for (let k = 0; k < n && !found; k++) {
        await page.locator(".seat.me .estate").nth(k).dispatchEvent("click");
        found = (await page.locator(".sheet button", { hasText: /^Demander/ }).count()) > 0;
        if (!found) await page.keyboard.press("Escape");
      }
      await must(found, "aucune fiche ne propose de demander le terrain manquant");
      await must(/Il te manque/.test((await page.locator(".sheet").textContent()) ?? ""), "la fiche ne dit pas ce qui manque pour construire");
      const bad = await faults(page);
      if (bad.length) throw new Error(`fiche ouverte, ${bad.join(" ; ")}`);
      await page.locator(".sheet button", { hasText: /^Demander/ }).first().click();
      await must((await page.locator(".trade-side:nth-child(2) .chip-btn.on").count()) === 1, "le terrain demandé n'est pas déjà coché");
      // Ni don, ni prêt : sans contrepartie, l'offre ne part pas et dit pourquoi ; une somme suffit.
      await must(page.locator(".modal-card .btn.primary").isDisabled(), "une offre sans contrepartie peut partir");
      await must(/Donne quelque chose en échange/.test((await page.locator(".modal-card").textContent()) ?? ""), "la fenêtre ne dit pas ce qui manque à l'offre");
      await page.locator(".trade-side:nth-child(1) input[type=number]").first().fill("50");
      await must(page.locator(".modal-card .btn.primary").isEnabled(), "l'offre ne peut pas partir");
      await page.keyboard.press("Escape");
    },
  ],
  "MonoFlop à 6, achat": [
    mono(6, (s, me) => turnOf(s, me) && s.stage.k === "buy"),
    async (page) => {
      await page.locator(".actions .primary").click();
      await page.locator(".caption:not([hidden])").waitFor({ timeout: 5000 });
      await must(/achète/.test((await page.locator(".caption").textContent()) ?? ""), "le sous-titre ne dit pas l'achat");
    },
  ],
  "MonoFlop à 4, enchère": [mono(4, (s, me) => s.stage.k === "auction" && s.stage.active.includes(me) && s.stage.bidder !== me), async (page) => must(visible(page, ".play .turn-clock"), "l'enchère n'affiche pas son compte à rebours")],
  "MonoFlop à 6, dette": [mono(6, (s, me) => turnOf(s, me) && s.stage.k === "debt"), async (page) => must(visible(page, ".debt"), "la dette n'est pas annoncée")],
  "MonoFlop à 2": [mono(2, (s, me) => turnOf(s, me) && s.stage.k === "roll" && s.round > 8), async () => {}],
  "Jour de paie à 6, choix": [jdp(6, (s, me) => s.stage.k === "choice" && s.stage.who === me), async (page) => must((await page.locator(".actions .btn").count()) >= 2, "les choix manquent")],
  "Jour de paie à 2, livret et prêt": [
    jdp(2, (s, me) => turnOf(s, me) && s.stage.k === "roll" && s.players[s.turn]!.pos < 15 && s.players[s.turn]!.cash > 1500 && !s.players[s.turn]!.savings && !s.players[s.turn]!.loans.length),
    async (page) => {
      const act = (text: string) => page.locator(".actions .btn", { hasText: text }).first().click({ timeout: 5000 });
      await must(visible(page, ".actions .primary"), "le lancer n'est pas visible");
      await act("Emprunter");
      await act("Emprunter 1");
      await page.locator(".seat.me .ledger", { hasText: "1 prêt" }).waitFor({ state: "attached", timeout: 5000 });
      await act("Livret");
      await act("1 000");
      // Il reste ouvert, à jour, pour verser encore.
      await page.locator(".actions", { hasText: /Livret\s:\s1\s000/ }).waitFor({ timeout: 5000 });
      await must(faultless(page), "le livret déborde");
    },
  ],
  "Jour de paie à 4, jour de paye": [jdp(4, (s, me) => s.stage.k === "payday" && s.stage.who === me && s.players[s.turn]!.loans.length > 0), async (page) => must(visible(page, ".actions .primary"), "le mois suivant n'est pas proposé")],
  "Jour de paie à 6, à court le 31": [short(6), async (page) => must((await page.locator(".actions .btn").count()) >= 2 && (await visible(page, ".debt")), "rien pour trouver l'argent")],
  "Jour de paie à 4, dettes le 31": [cornered(4, owing), async (page) => must((await page.locator(".actions .btn").count()) >= 4 && (await visible(page, ".receipt")), "les cartes à vendre ou le détail de la paye manquent")],
  "Jour de paie à 6, loterie": [jdp(6, (s, me) => s.stage.k === "lottery" && s.stage.waiting.includes(me) && Object.keys(s.stage.picks).length > 0), async (page) => must((await page.locator(".bids .btn").count()) === 6 && (await visible(page, ".play .turn-clock")), "la loterie ne se comprend pas")],
  "Jour de paie à 6, enchère": [auctioned(6), async (page) => must((await visible(page, ".play .turn-clock")) && (await page.locator(".bids .btn").count()) === 3, "l'enchère ne se comprend pas")],
};

const run = (w: number, h: number, text: number) => ([tag, [seed, check]]: [string, (typeof CASES)[string]]) =>
  withTripot(`e2e:interface ${w}${text === 100 ? "" : ` texte ${text} %`} ${tag}`, async ({ browser, base, errors }) => {
    const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
    page.setDefaultTimeout(90_000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript("globalThis.__name ??= (f) => f");
    await page.addInitScript((t) => void (location.protocol.startsWith("http") && localStorage.setItem("tripot.taille", String(t))), text);
    await installBlinds(page);
    await beJoueur(page, base, 0);
    await page.goto(`${base}/?fast`);
    await page.locator(".pause-veil button").first().waitFor();
    await page.locator(".pause-veil button").first().click();
    await page.locator(".seat").first().waitFor();
    await page.waitForFunction(() => document.querySelector(".table")?.getAttribute("aria-busy") !== "true");
    const bad = await faults(page);
    if (bad.length) throw new Error(bad.join(" ; "));
    await check(page);
  }, { seed });

let failed = 0;
// Deux pages à la fois : au-delà, une machine partagée et sans carte graphique met trop longtemps à ouvrir les plateaux.
let count = 0;
for (const [w, h, text] of SIZES) {
  const cases = Object.entries(CASES).filter(([tag]) => tag.includes(process.argv[2] ?? "") && (text === 100 || tag.includes("à 6")));
  count += cases.length;
  for (let k = 0; k < cases.length; k += 2) failed += (await Promise.all(cases.slice(k, k + 2).map(run(w, h, text)))).filter(Boolean).length;
}
console.log(failed ? `${failed} cas en échec` : `${count} cas passés`);
process.exit(failed ? 1 : 0);
