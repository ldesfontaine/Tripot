import { GAMES, GAME_IDS, SETTINGS_FIELDS, normalizeRoomCode, type GameId } from "@tripot/shared";
import { h } from "./dom.js";
import type { Screen, Shell } from "./screen.js";

/*
 * Accueil : le mur du Tripot. Les jeux sont trois affiches éclairées ; on en choisit une, on ouvre
 * la salle. À droite du comptoir, un code suffit pour rejoindre les autres.
 */

const LAST_GAME = "tripot.jeu";

const seats = (id: GameId): string => {
  const f = SETTINGS_FIELDS[id].find((x) => x.key === "maxPlayers");
  return `${GAMES[id].minPlayers} à ${f?.type === "int" ? f.max : GAMES[id].minPlayers} joueurs`;
};

export const poster = (id: GameId): HTMLElement => h("img", { attrs: { src: `/art/${id}.webp`, alt: "", width: 900, height: 1200, draggable: "false" } });

export function homeScreen(shell: Shell, o: { create: (game: GameId, name: string | null) => void; rename: () => void; guide: () => void }): Screen {
  const last = localStorage.getItem(LAST_GAME) as GameId | null;
  let game: GameId = last && GAME_IDS.includes(last) ? last : "monoflop";
  const open = h("button", { class: "btn primary big", attrs: { type: "submit" } });
  const cards = GAME_IDS.map((id) => {
    const b = h(
      "button",
      { class: `poster ${id}`, on: { click: () => pick(id), dblclick: () => create() } },
      poster(id),
      h("span", { class: "poster-text" }, h("strong", {}, GAMES[id].name), h("span", {}, GAMES[id].tagline), h("span", { class: "poster-seats" }, seats(id))),
    );
    return [id, b] as const;
  });
  const pick = (id: GameId) => {
    game = id;
    localStorage.setItem(LAST_GAME, id);
    for (const [k, b] of cards) b.setAttribute("aria-pressed", String(k === id));
    open.textContent = `Ouvrir une salle ${GAMES[id].name}`;
  };
  const name = h("input", { attrs: { placeholder: "Nom de la salle", maxlength: 40, autocomplete: "off", "aria-label": "Nom de la salle" } });
  const create = () => o.create(game, name.value.trim() || null);

  const code = h("input", { class: "code-input", attrs: { placeholder: "CODE", maxlength: 7, autocomplete: "off", spellcheck: "false", "aria-label": "Code de la salle" } });
  const join = () => {
    const c = normalizeRoomCode(code.value);
    if (!c) return shell.toast("Un code fait 5 lettres ou chiffres, par exemple K7QMD.");
    shell.act({ t: "room.join", code: c });
    code.value = "";
  };
  code.addEventListener("input", () => {
    code.value = code.value.toUpperCase();
    if (normalizeRoomCode(code.value)) join();
  });
  const form = (cls: string, submit: () => void, ...children: HTMLElement[]) => h("form", { class: cls, on: { submit: (e) => (e.preventDefault(), submit()) } }, ...children);
  pick(game);
  const who = h("button", { class: "link", attrs: { title: "Changer de pseudo" }, on: { click: o.rename } });

  return {
    el: h(
      "section",
      { class: "den" },
      h("div", { class: "posters" }, ...cards.map(([, b]) => b)),
      h(
        "div",
        { class: "counter" },
        form("counter-open", create, name, open),
        form("counter-join", join, code, h("button", { class: "btn", attrs: { type: "submit" } }, "Rejoindre")),
        h("p", { class: "counter-foot" }, who, h("button", { class: "link", on: { click: o.guide } }, "Comment ça marche ?")),
      ),
    ),
    update: (s) => {
      who.textContent = `Tu joues sous le nom de ${s.name ?? ""}`;
    },
  };
}
