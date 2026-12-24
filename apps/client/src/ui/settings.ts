import { GAME_TITLES, type GameId } from "@tripot/shared";
import { announce } from "../games/common/cadence.js";
import { CAPS, SIZES, advicePref, calmPref, cameraPref, capPref, dressPage, ecoPref, fpsPref, onSetting, pingPref, qualityPref, shakePref, sizePref, speedPref, told } from "../games/common/prefs.js";
import { duckPref, heistKeys, walkPref } from "../games/theheist/keys.js";
import { fineMatter } from "../games/theheist/matters.js";
import { BRIGHTNESS, FIELD, REACH, SPEED, TALL, bright, field, flip, reach, speed, tall, view } from "../games/theheist/view.js";
import { stickKeys } from "../games/thestick/controls.js";
import { readPerf } from "../perf.js";
import { DEFAULT_VOLUME, inFamily, onSoundChange, resetSound, setAway, setFamily, setMaster, sfx, soundSettings, toggleMute, isMuted, tone, type Family } from "../sound.js";
import { h } from "./dom.js";
import { FIXED, fixedKeys, keyTable } from "./keymap.js";
import { fullscreen, setFullscreen } from "./pointer.js";
import { choice, slide, yesNo, type Row } from "./rows.js";

/*
 * Les réglages, un seul écran pour tout le site : cinq onglets, des groupes titrés, une ligne par réglage (étude : docs/etudes/reglages-et-menu.md).
 * En partie, seules les lignes qui agissent sur ce jeu sont là, et tout s'applique aussitôt.
 */

export const TABS = ["video", "souris", "commandes", "son", "interface"] as const;
export type Tab = (typeof TABS)[number];
const NAMES: Record<Tab, string> = { video: "Vidéo", souris: "Souris et caméra", commandes: "Commandes", son: "Son", interface: "Interface et accessibilité" };

const BOARDS: readonly GameId[] = ["monoflop", "jour-de-paie"];
const HEIST: readonly GameId[] = ["theheist"];
const STICK: readonly GameId[] = ["thestick"];

/** Une ligne qui n'agit que dans ces jeux : ailleurs en partie, elle n'est pas là ; hors partie, elle dit lesquels. */
interface Line {
  row: Row;
  games?: readonly GameId[];
}
interface Group {
  title: string;
  rows: (Row | Line)[];
}
const only = (games: readonly GameId[], ...rows: Row[]): Line[] => rows.map((row) => ({ row, games }));
const lineOf = (x: Row | Line): Line => ("row" in x ? x : { row: x });

/** Une préférence à deux valeurs, telle que la garde prefs.ts. */
const onOff = (label: string, help: string, pref: { get(): "oui" | "non"; set(v: "oui" | "non"): void }, base: "oui" | "non", then: () => void = () => {}): Row =>
  yesNo({ label, help, get: () => pref.get() === "oui", set: (on) => (pref.set(on ? "oui" : "non"), then()), reset: () => (pref.set(base), then()) });
/** Un curseur de TheHeist : la partie ouverte le relit. */
const heist = (label: string, r: typeof FIELD, pref: typeof field, more: { shown?: number; digits?: number; unit?: string; help?: string }): Row => slide({ label, ...r, ...more, get: pref.get, set: (v) => (pref.set(v), told()) });

/** Refaire les images coûte cher : passer d'un cran à l'autre avec les flèches n'applique que celui où l'on s'arrête. */
let settling = 0;
const settle = (): void => {
  clearTimeout(settling);
  settling = window.setTimeout(announce, 350);
};

/** Ce que l'automatique a choisi pour la partie ouverte : le cran, et la part de la finesse de l'écran. */
const chosen = (): string => {
  const { auto, level, scale } = readPerf();
  return auto && level ? `Automatique (${level}, ${Math.round((scale ?? 1) * 100)}\u00a0%)` : "Automatique";
};
const LEVELS = [["auto", chosen], ["basse", "Basse"], ["moyenne", "Moyenne"], ["haute", "Haute"]] as const;

function video(): Group[] {
  const quality = choice({
    label: "Qualité",
    help: "Automatique : suit ta carte graphique, et lui laisse de quoi souffler. Le pourcentage est la finesse de l'image.",
    options: LEVELS, get: qualityPref.get, set: (v) => (qualityPref.set(v), settle()), reset: () => (qualityPref.set("auto"), announce()),
  });
  return [
    {
      title: "Affichage",
      rows: [
        choice({ label: "Mode d'affichage", options: [["fenetre", "Fenêtre"], ["plein", "Plein écran"]], get: () => (fullscreen() ? "plein" : "fenetre"), set: (v) => void setFullscreen(v === "plein"), reset: () => {} }),
        choice({ label: "Limite d'images", help: "Images par seconde. Moins il y en a, moins la machine chauffe.", options: CAPS.map((c) => [c, c === "sans limite" ? "Sans limite" : c] as const), get: capPref.get, set: (v) => (capPref.set(v), announce()), reset: () => (capPref.set("60"), announce()) }),
        ...only(HEIST, heist("Luminosité", BRIGHTNESS, bright, { shown: 100, unit: " %", help: "Un joueur caché reste caché." })),
      ],
    },
    {
      title: "Graphismes",
      rows: [
        quality,
        ...only(HEIST, yesNo({ label: "Textures détaillées", get: fineMatter.get, set: (on) => (fineMatter.set(on), told()), reset: () => (fineMatter.set(true), told()) })),
        onOff("Mode économie", "30 images par seconde et image allégée, pour un portable.", ecoPref, "non", announce),
      ],
    },
  ];
}

const mouse = (): Group[] => [
  {
    title: "Souris",
    rows: only(
      HEIST,
      heist("Sensibilité", SPEED, speed, { digits: 2 }),
      heist("Sensibilité verticale", TALL, tall, { digits: 2, help: "Multiplie la sensibilité quand on regarde en haut ou en bas." }),
      yesNo({ label: "Inverser l'axe vertical", get: flip.get, set: (on) => (flip.set(on), told()), reset: () => (flip.set(false), told()) }),
    ),
  },
  {
    title: "Caméra",
    rows: [
      ...only(
        HEIST,
        choice({ label: "Vue", options: [["epaule", "3e personne"], ["yeux", "1re personne"]], get: view.get, set: (v) => (view.set(v), told()), reset: () => (view.set("epaule"), told()) }),
        heist("Champ de vision", FIELD, field, { unit: "°" }),
        heist("Distance de la caméra", REACH, reach, { shown: 100, unit: " %", help: "En 3e personne." }),
      ),
      ...only(BOARDS, choice({ label: "Caméra", options: [["cinéma", "Suit la partie"], ["fixe", "Fixe"]], get: cameraPref.get, set: cameraPref.set, reset: () => cameraPref.set("cinéma") })),
    ],
  },
];

/** Un son témoin, au volume choisi, quand on lâche le curseur. */
const SAMPLES: Record<Family | "master", () => void> = {
  master: () => sfx.coin(),
  jeu: () => sfx.dice(),
  ambiance: () => sfx.omen(1, true),
  annonces: () => sfx.notice(),
  coeur: () => inFamily("coeur", () => (tone(58, 0.12, { gain: 0.14, slide: 0.7 }), tone(50, 0.12, { gain: 0.1, slide: 0.7, delay: 0.16 }))),
  tour: () => sfx.turn(),
};
const volume = (label: string, of: Family | "master", help = ""): Row =>
  slide({
    label, help, min: 0, max: 100, step: 1, base: DEFAULT_VOLUME, unit: " %", done: SAMPLES[of],
    get: () => (of === "master" ? soundSettings().master : soundSettings().families[of]),
    set: (v) => (of === "master" ? setMaster(v) : setFamily(of, v)),
  });

/** Les plateaux sonnent quand vient mon tour, même fenêtre derrière : ailleurs, ce choix n'a pas de sens, et « Coupé » le laisse aux plateaux. */
const behind = (boards: boolean): Row => {
  const label = "Son en arrière-plan";
  const help = "Quand une autre fenêtre est devant.";
  const reset = (): void => setAway("tour");
  return boards
    ? choice({ label, help, reset, options: [["rien", "Coupé"], ["tour", "Mon tour"], ["tout", "Tout"]], get: () => soundSettings().away, set: setAway })
    : choice<"tour" | "tout">({ label, help, reset, options: [["tour", "Coupé"], ["tout", "Tout"]], get: () => (soundSettings().away === "tout" ? "tout" : "tour"), set: setAway });
};

const sound = (boards: boolean): Group[] => [
  {
    title: "Volume",
    rows: [
      volume("Général", "master"),
      volume("Effets", "jeu"),
      volume("Ambiance", "ambiance", "Le fond du lieu, et ce qui s'y passe."),
      volume("Interface", "annonces", "Départ, victoire, alertes, erreurs."),
      ...only(HEIST, volume("Battement de cœur", "coeur", "Quand un vigile approche.")),
      ...only(BOARDS, volume("À toi de jouer", "tour")),
    ],
  },
  { title: "Options", rows: [behind(boards), yesNo({ label: "Couper le son", get: isMuted, set: (on) => void (on !== isMuted() && toggleMute()), reset: () => {} })] },
];

const face = (): Group[] => [
  {
    title: "Affichage",
    rows: [
      choice({ label: "Taille du texte", options: SIZES.map((s) => [s, `${s} %`] as const), get: sizePref.get, set: sizePref.set, reset: () => sizePref.set("100") }),
      onOff("Conseils en jeu", "Une phrase au moment utile, une seule fois.", advicePref, "oui"),
      onOff("Images par seconde", "En haut de l'écran.", fpsPref, "non"),
      onOff("Ping", "En haut de l'écran.", pingPref, "non"),
    ],
  },
  {
    title: "Mouvement",
    rows: [
      yesNo({ label: "Réduire les animations", get: calmPref.get, set: calmPref.set, reset: () => calmPref.set(null) }),
      ...only(STICK, choice({ label: "Secousses", options: [["aucune", "Aucune"], ["légère", "Légères"], ["forte", "Fortes"]], get: shakePref.get, set: shakePref.set, reset: () => shakePref.set("légère") })),
      ...only(BOARDS, choice({ label: "Vitesse des animations", options: [["lente", "Lente"], ["normale", "Normale"], ["rapide", "Rapide"]], get: speedPref.get, set: speedPref.set, reset: () => speedPref.set("lente") })),
    ],
  },
];

const BOARD_KEYS = [["Action principale", "Espace"], ["Zoom", "Molette"], ["Tourner la vue", "Glisser"], ["Recentrer", "Double clic"]] as const;

export interface SettingsPage {
  el: HTMLElement;
  /** Ouvre cet onglet. */
  show(tab: Tab): void;
  destroy(): void;
}

/** `game` : la partie en cours, ou celle qu'on prépare ; `playing` : elle est derrière l'écran. */
export function settingsPage(o: { game: GameId | null; playing: boolean; tab: Tab }): SettingsPage {
  let open: Tab = o.tab;
  let rows: Row[] = [];
  let undo: () => void = () => {};
  /** Hors partie, les touches de quel jeu. */
  let keysOf: GameId = o.game ?? "theheist";
  const acts = (l: Line): boolean => !o.playing || !l.games || l.games.includes(o.game!);
  const make: Record<Exclude<Tab, "commandes">, () => Group[]> = { video, souris: mouse, son: () => sound(!o.playing || BOARDS.includes(o.game!)), interface: face };
  /** Les groupes de cet onglet, sans les lignes qui n'agiraient pas ici. */
  const groups = (t: Exclude<Tab, "commandes">): { title: string; rows: Row[] }[] =>
    make[t]()
      .map((g) => ({ title: g.title, rows: g.rows.map(lineOf).filter(acts).map((l) => (!o.playing && l.games && l.row.el.firstElementChild!.append(h("small", {}, l.games === BOARDS ? "Plateaux" : GAME_TITLES[l.games[0]!])), l.row)) }))
      .filter((g) => g.rows.length);

  const help = h("p", { class: "opt-help", attrs: { role: "status" } });
  const body = h("div", { class: "opt-body", attrs: { role: "tabpanel" } });
  const back = h("button", { class: "link", attrs: { type: "button" }, on: { click: () => (undo(), back.blur()) } }, "Valeurs par défaut");
  const tabs = TABS.filter((t) => t === "commandes" || groups(t).length).map((t) => {
    const b = h("button", { class: "opt-tab", attrs: { type: "button", role: "tab", "data-tab": t }, on: { click: () => show(t) } }, NAMES[t]);
    return [t, b] as const;
  });
  const bar = h("div", { class: "opt-tabs", attrs: { role: "tablist" } }, ...tabs.map(([, b]) => b));
  const say = (text: string): void => void (help.textContent = text);

  const section = (g: { title: string; rows: Row[] }): HTMLElement => h("section", { class: "opts" }, h("h3", {}, g.title), ...g.rows.map((r) => r.el));
  let leaveKeys: () => void = () => {};

  const keys = (): void => {
    const pick = (g: GameId): void => ((keysOf = g), show("commandes"));
    const book = keysOf === "theheist" ? heistKeys() : keysOf === "thestick" ? stickKeys() : null;
    const table = book && keyTable(book, say);
    leaveKeys = () => table?.destroy();
    rows = keysOf === "theheist" ? [["Marcher", walkPref] as const, ["S'accroupir", duckPref] as const].map(([label, pref]) => choice({ label, options: [["maintenir", "Maintenir"], ["basculer", "Basculer"]], get: pref.get, set: pref.set, reset: () => pref.set("maintenir") })) : [];
    undo = () => (table?.reset(), rows.forEach((r) => r.reset()));
    // Hors partie, chaque jeu a ses touches ; en partie, seulement celles du jeu.
    const which = h("div", { class: "opt-box cells keys-game" }, ...([["theheist", "TheHeist"], ["thestick", "TheStick"], ["monoflop", "Plateaux"]] as const).map(([g, text]) => h("button", { class: "opt-cell", attrs: { type: "button", role: "radio", "aria-checked": String(BOARDS.includes(keysOf) ? g === "monoflop" : g === keysOf) }, on: { click: () => pick(g) } }, text)));
    body.replaceChildren(
      ...(o.playing ? [] : [which]),
      ...(table ? table.els : [fixedKeys("Plateau", BOARD_KEYS)]),
      ...(rows.length ? [section({ title: "Maniement", rows })] : []),
      fixedKeys("Partout", FIXED),
    );
  };

  function show(tab: Tab): void {
    leaveKeys();
    leaveKeys = () => {};
    open = tab;
    say("");
    for (const [t, b] of tabs) b.setAttribute("aria-selected", String(t === tab)), (b.tabIndex = t === tab ? 0 : -1);
    if (tab === "commandes") keys();
    else {
      const list = groups(tab);
      rows = list.flatMap((g) => g.rows);
      undo = tab === "son" ? resetSound : () => rows.forEach((r) => r.reset());
      body.replaceChildren(...list.map(section));
    }
    body.scrollTop = 0;
  }

  // L'aide de la ligne survolée, ou de celle qui a le clavier.
  const hint = (e: Event): void => {
    const row = e.target instanceof Element ? e.target.closest(".opt") : null;
    const found = row && rows.find((r) => r.el === row);
    if (found) say(found.help);
  };
  body.addEventListener("pointerover", hint);
  body.addEventListener("focusin", hint);

  const el = h("div", { class: "options" }, bar, body, h("footer", {}, help, back));
  el.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (t.getAttribute("role") === "tab" && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      const list = tabs.map(([x]) => x);
      const next = list[(list.indexOf(open) + (e.key === "ArrowRight" ? 1 : list.length - 1)) % list.length]!;
      e.preventDefault();
      show(next);
      return void tabs.find(([x]) => x === next)![1].focus();
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const stops = [...body.querySelectorAll<HTMLElement>('.opt-box[tabindex="0"], .opt-range, .key')].filter((x, k, all) => !x.classList.contains("key") || all[k - 1]?.closest(".keys-row") !== x.closest(".keys-row"));
    const at = stops.findIndex((x) => x === t || x.closest(".keys-row")?.contains(t));
    e.preventDefault();
    const to = at < 0 ? stops[0] : e.key === "ArrowUp" && at === 0 ? tabs.find(([x]) => x === open)![1] : stops[Math.min(stops.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))];
    to?.focus();
  });
  show(tabs.some(([t]) => t === open) ? open : "video");

  // Une valeur changée ailleurs (touche M, plein écran quitté, « Valeurs par défaut ») se relit ici.
  const redraw = (): void => rows.forEach((r) => r.draw());
  const offs = [onSetting(redraw), onSoundChange(redraw)];
  // La partie continue derrière : la qualité automatique peut changer sous nos yeux.
  const live = o.playing ? window.setInterval(() => open === "video" && redraw(), 500) : 0;
  document.addEventListener("fullscreenchange", redraw);
  return { el, show, destroy: () => (leaveKeys(), clearInterval(live), offs.forEach((f) => f()), document.removeEventListener("fullscreenchange", redraw)) };
}

/** Au démarrage, et à chaque changement : ce qui touche toute la page. */
export function dressFromSettings(): void {
  dressPage();
  onSetting(dressPage);
}
