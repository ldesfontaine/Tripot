/* Joueurs automatiques qui cliquent dans la vraie interface (parcours, endurance, showcase). */

/** Ordre de préférence des boutons d'action de chaque jeu. */
export const MONOFLOP = [/^Construire/, /^Acheter/, /^Payer \d/, /^Lancer|^Tenter/, /^Rester/, /^\d[\d\s  ]* F$/, /^Je me retire/, /^Finir le tour/, /^Laisser/, /faillite/i];

/** Joue une action pour le premier joueur qui en a une. Retourne le libellé cliqué, ou null. */
export async function playOne(pages, prefs, skipLabel = () => false) {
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
      [prefs.filter((r) => !skipLabel(r)).map((r) => [r.source, r.flags])],
    );
    if (label) return label;
  }
  return null;
}

/** Enchaîne `n` actions (ou jusqu'à la fin de partie). Retourne le nombre d'actions jouées. */
export async function playMany(pages, prefs, n, { onAction } = {}) {
  let done = 0;
  let idle = 0;
  while (done < n && idle < 400) {
    if (await pages[0].evaluate(() => !!document.querySelector(".podium:not([hidden])"))) break;
    const label = await playOne(pages, prefs);
    if (label) {
      done++;
      idle = 0;
      await onAction?.(label, done);
    } else {
      idle++;
      await pages[0].waitForTimeout(25);
    }
  }
  return done;
}
