/* Joueurs automatiques qui cliquent dans la vraie interface (parcours, endurance, showcase). */

/** Ordre de préférence des boutons d'action de chaque jeu. */
export const MONOFLOP = [/^Construire/, /^Acheter/, /^Payer \d/, /^Couvrir/, /^Lancer|^Tenter/, /^Rester/, /^\d[\d\s  ]* F$/, /^Je me retire/, /^Finir le tour/, /^Laisser/, /faillite/i];

export const JOUR_DE_PAIE = [/^Lancer le dé/, /^Finir le tour/, /^Acheter/, /^(?!Emprunter|Rembourser|Ne rien vendre).+/, /^Ne rien vendre/];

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

/** Pilote de TheStick, exécuté dans la page : fonce sur l'adversaire le plus proche et frappe. */
export const FIGHT_PILOT = () => {
  const held = new Set();
  const key = (code, down) => {
    if (down === held.has(code)) return;
    if (down) held.add(code);
    else held.delete(code);
    window.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code }));
  };
  let t = 0;
  clearInterval(window.__pilot);
  window.__pilot = setInterval(() => {
    const st = window.__thestick;
    if (!st || document.querySelector(".podium:not([hidden])")) {
      for (const k of [...held]) key(k, false);
      return clearInterval(window.__pilot);
    }
    t++;
    const all = st.fighters();
    const me = all.find((f) => f.slot === st.slot());
    const foe = all.filter((f) => f.slot !== st.slot() && f.lives > 0).sort((p, q) => Math.abs(p.x - me?.x) - Math.abs(q.x - me?.x))[0];
    if (!me || !foe) return;
    // Hors du plateau : revenir au centre avant tout ; sinon, aller au contact et cogner.
    const out = me.x < 280 || me.x > 1320;
    const dx = (out ? 800 : foe.x) - me.x;
    key("KeyD", dx > 30 || (dx > 0 && t % 6 === 4));
    key("KeyA", dx < -30 || (dx < 0 && t % 6 === 4));
    key("Space", t % 20 < 2 && (out || Math.abs(dx) > 60 || foe.y < me.y - 40));
    key("KeyW", foe.y < me.y - 60);
    key("KeyJ", Math.abs(dx) < 80 && t % 6 < 2);
    key("KeyK", t % 40 === 0);
  }, 20);
};
