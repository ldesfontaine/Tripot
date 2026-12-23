import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/* Joueurs automatiques qui cliquent dans la vraie interface (parcours, endurance, showcase). */

/** Ordre de préférence des boutons d'action de chaque jeu. */
// La première mise est libre : on ouvre à 10 F, puis on se retire. Surenchérir de dix francs en dix francs n'en finirait pas.
export const MONOFLOP = [/^Construire/, /^Acheter/, /^Payer \d/, /^Couvrir/, /^Lancer|^Relancer|^Tenter|^Dernier essai/, /^10[\s  ]F$/, /^Je me retire|^Je la laisse/, /^Finir le tour/, /^Laisser/, /faillite/i];

/** Jour de paie : on lance, on achète ce qu'on peut payer, on s'assure, on vend ; à court, on puise, on emprunte, on vend aux enchères. */
export const JOUR_DE_PAIE = [/^Lancer le dé/, /^Commencer le mois/, /^Acheter/, /^S'assurer/, /^Je passe/, /^Retirer /, /^(?!Emprunter|Rendre|Miser|Tout|Fermer|Livret|En cas|Verser|Refuser|Ne rien vendre|Me retirer|Oui, me|\d).+/, /^Refuser/, /^Ne rien vendre/, /^Emprunter \d/, /^Miser/, /^Me retirer|^Oui, me/];

/** Joue une action pour le premier joueur qui en a une. Retourne le libellé cliqué, ou null. */
export async function playOne(pages, prefs) {
  for (const p of pages) {
    const label = await p.evaluate(
      ([res]) => {
        const btns = [...document.querySelectorAll(".actions button:not([disabled])")];
        for (const [src, flags] of res) {
          const re = new RegExp(src, flags);
          const b = btns.find((x) => re.test(x.textContent.trim()));
          if (b) {
            const label = b.textContent.trim();
            b.click();
            return label;
          }
        }
        return null;
      },
      [prefs.map((r) => [r.source, r.flags])],
    );
    if (label) return label;
  }
  return null;
}

/** Enchaîne `n` actions (ou jusqu'à la fin de partie). Retourne le nombre d'actions jouées. */
export async function playMany(pages, prefs, n, { onAction } = {}) {
  let done = 0;
  let idle = 0;
  while (done < n) {
    if (await pages[0].evaluate(() => !!document.querySelector(".podium:not([hidden])"))) break;
    const label = await playOne(pages, prefs);
    if (label) {
      done++;
      idle = 0;
      await onAction?.(label, done);
    } else {
      // Une enchère peut courir 28 s ; au-delà, la partie est vraiment bloquée : on dit où.
      if (++idle > 1400) {
        const state = await Promise.all(pages.map((p) => p.evaluate(() => document.querySelector(".turn")?.innerText.replace(/\n+/g, " | "))));
        throw new Error(`plus personne ne peut agir :\n${state.join("\n")}`);
      }
      await pages[0].waitForTimeout(25);
    }
  }
  return done;
}

/** Joue tout seul dans la page : un clic par demi-seconde sur le premier bouton utile. */
export const autoplay = (prefs) => {
  clearInterval(window.__auto);
  const res = prefs.map(([src, flags]) => new RegExp(src, flags));
  window.__auto = setInterval(() => {
    if (document.querySelector(".podium:not([hidden])")) return clearInterval(window.__auto);
    const card = document.querySelector(".drawn-card:not([hidden])");
    if (card) return card.click();
    const btns = [...document.querySelectorAll(".actions button:not([disabled])")];
    for (const re of res) {
      const b = btns.find((x) => re.test(x.textContent.trim()));
      if (b) return b.click();
    }
  }, 500);
};

/** Touches d'origine de chaque bouton, dans l'ordre des bits de Btn. */
const CODES = ["KeyA", "KeyD", "Space", "KeyS", "KeyI", "KeyW", "KeyO"];

/**
 * Pilote de TheStick : le robot de combat, compilé puis exécuté dans la page. Il lit ce que voit un
 * joueur et n'agit que par de vrais appuis de touches.
 */
export async function pilotFight(page) {
  const { buildSync } = createRequire(new URL("../../apps/server/package.json", import.meta.url))("esbuild");
  const src = fileURLToPath(new URL("../../packages/shared/src/games/thestick/robot.ts", import.meta.url));
  const [{ text }] = buildSync({ entryPoints: [src], bundle: true, write: false, format: "iife", globalName: "__robot" }).outputFiles;
  await page.evaluate(`${text}; window.__robot = __robot;`);
  await page.evaluate((codes) => {
    let held = 0;
    const press = (keys) => {
      codes.forEach((code, bit) => {
        const down = (keys >> bit) & 1;
        if (down !== ((held >> bit) & 1)) window.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code }));
      });
      held = keys;
    };
    const mind = { random: Math.random, greed: 0.4, caution: 0.7 };
    clearInterval(window.__pilot);
    window.__pilot = setInterval(() => {
      if (!window.__thestick || document.querySelector(".podium:not([hidden])")) {
        press(0);
        return clearInterval(window.__pilot);
      }
      const v = window.__thestick.view();
      if (v) press(window.__robot.robotKeys({ ...v, friends: () => false }, window.__thestick.slot(), held, mind));
    }, 20);
  }, CODES);
}
