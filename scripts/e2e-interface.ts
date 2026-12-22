/*
 * L'interface des plateaux, à trois tailles d'écran, de 2 à 6 joueurs aux noms de 16 lettres : rien ne
 * déborde ni ne se chevauche, ce qui sert est visible sans clic, le reste s'ouvre à la demande.
 *   pnpm build && pnpm e2e:interface
 */
import type { Page } from "playwright-core";
import { TILES, regionTiles, type GameId, type JourDePaie, type MonoFlop } from "../packages/shared/src/index.ts";
import { withTripot } from "./lib/harness.mjs";
import { jourDePaieStep, monoflopStep } from "./lib/robots.ts";
import { beJoueur, playScene, writeScene, type Scene } from "./lib/stage.ts";
import { installBlinds } from "./lib/tape.mjs";

const NAMES = ["Maximilienne-Ana", "Bob", "Jean-Christophe2", "Wolfgang Mozart.", "Eve", "Frederic le Gran"];
const ME = NAMES[0]!;
const SIZES = [[1366, 768], [1440, 900], [1920, 1080]] as const;
type State = MonoFlop.MState | JourDePaie.JState;

/** Une enchère dure vingt secondes, moins que l'ouverture d'un plateau sur une machine chargée : elle attend. */
const patient = (s: State): void => {
  if (s.stage.k === "auction") s.stage.deadline += 600_000;
};

/** Première graine où la partie passe par cet état. */
function scene<S extends State>(game: GameId, n: number, step: Scene<S>["step"], until: (s: S, me: string) => boolean): (dir: string) => unknown {
  return (dir) => {
    for (let seed = 1; seed < 80; seed++) {
      const mine = (s: S) => s.players.find((p) => p.name === ME)!.id;
      const sc: Scene<S> = { game, names: NAMES.slice(0, n), seed, settings: { idleSec: 0 }, step, until: (s) => !!s.ended || until(s, mine(s)), prep: patient };
      if (!playScene(sc).state.ended) return writeScene(dir, sc);
    }
    throw new Error("aucune graine ne mène à cet état");
  };
}
const mono = (n: number, until: (s: MonoFlop.MState, me: string) => boolean) => scene<MonoFlop.MState>("monoflop", n, monoflopStep, until);
const jdp = (n: number, until: (s: JourDePaie.JState, me: string) => boolean) => scene<JourDePaie.JState>("jour-de-paie", n, jourDePaieStep, until);
const turnOf = (s: State, me: string) => s.players[s.turn]!.id === me;

/** Un de mes terrains dont ce qui manque à la région est à un autre joueur. */
const wish = (s: MonoFlop.MState, me: string) =>
  s.tiles.findIndex((o, i) => o.owner === me && TILES[i]!.region !== undefined && regionTiles(TILES[i]!.region!).some((r) => s.tiles[r]!.owner && s.tiles[r]!.owner !== me)) + 1;

const visible = (page: Page, sel: string) => page.locator(sel).first().isVisible();
async function must(ok: boolean | Promise<boolean>, what: string): Promise<void> {
  if (!(await ok)) throw new Error(what);
}

/** Aucun texte coupé, aucune pièce hors de l'écran, aucune pièce sur une autre. */
const faults = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const box = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => e.offsetParent && getComputedStyle(e).visibility !== "hidden" && e.getBoundingClientRect().width > 0);
    for (const e of box(".chip .pname, .chip .cash, .btn span, .turn-title h2")) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline") out.push(`coupé : ${e.textContent}`);
    const parts = [".turn-title h2", ".seats", ".play > *", ".offers .offer", ".journal-panel", ".sheet", ".chat-toggle", ".bar nav"].flatMap((sel) => box(sel).map((e) => ({ sel, r: e.getBoundingClientRect() })));
    for (const { sel, r } of parts) if (r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(`hors de l'écran : ${sel}`);
    parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => {
      if (a.sel === b.sel) return;
      if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) out.push(`${a.sel} sur ${b.sel}`);
    }));
    return out;
  });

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
      await page.locator(".bar-tools button", { hasText: "Journal" }).click();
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
  "Jour de paie à 4, vote": [jdp(4, (s, me) => s.stage.k === "vote" && s.stage.voters.includes(me) && !s.stage.votes[me]), async (page) => must((await page.locator(".actions .btn").count()) >= 1, "le vote manque")],
  "Jour de paie à 2, ma banque": [
    jdp(2, (s, me) => turnOf(s, me) && s.stage.k === "done" && s.players[s.turn]!.cash > 1000 && !s.players[s.turn]!.loan),
    async (page) => {
      await must(!(await visible(page, ".actions >> text=Emprunter")), "la banque s'affiche alors qu'elle ne sert pas");
      await page.hover(".seat.me .chip");
      await page.locator(".seat.me .bank button", { hasText: "Emprunter 500" }).click({ timeout: 5000 });
      await page.locator(".seat.me .ledger", { hasText: "prêt" }).waitFor({ state: "attached", timeout: 5000 });
    },
  ],
};

const run = (w: number, h: number) => ([tag, [seed, check]]: [string, (typeof CASES)[string]]) =>
  withTripot(`e2e:interface ${w} ${tag}`, async ({ browser, base, errors }) => {
    const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
    page.setDefaultTimeout(90_000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript("globalThis.__name ??= (f) => f");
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
for (const [w, h] of SIZES) {
  const cases = Object.entries(CASES);
  for (let k = 0; k < cases.length; k += 2) failed += (await Promise.all(cases.slice(k, k + 2).map(run(w, h)))).filter(Boolean).length;
}
console.log(failed ? `${failed} cas en échec` : `${SIZES.length * Object.keys(CASES).length} cas passés`);
process.exit(failed ? 1 : 0);
