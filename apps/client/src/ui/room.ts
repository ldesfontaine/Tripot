import { GAMES, GAME_IDS, PLAYER_COLORS, SETTINGS_FIELDS, type AnySettings, type RoomView } from "@tripot/shared";
import { FAST } from "../games/common/prefs.js";
import { PRACTICE } from "../games/registry.js";
import type { ClientState } from "../net/client.js";
import { COLOR_NAMES } from "./account.js";
import { clear, dot, h, hex } from "./dom.js";
import { settingControl } from "./fields.js";
import { GUEST_TAG, awaitingHost, doorTools, kickButton, steady } from "./host.js";
import { poster } from "./home.js";
import type { Screen, Shell } from "./screen.js";
import { youTag } from "./you.js";
import { changed, unready, type Seen } from "./unready.js";

/* Salle d'attente : l'affiche du jeu à gauche ; joueurs, invitation et règles à droite. */

export function roomScreen(shell: Shell): Screen {
  let room: RoomView | null = null;
  let fieldsFor = "";
  let artFor = "";
  /** Le lieu de TheHeist déjà demandé pendant l'attente. */
  let placeFor = "";
  /** Entraînement ouvert à la place de l'affiche. */
  let training: { el: HTMLElement; destroy: () => void } | null = null;
  const train = (on: boolean) => {
    training?.destroy();
    training = null;
    const me = room?.players.find((p) => p.id === shell.me()?.id);
    const game = PRACTICE[artFor as keyof typeof PRACTICE];
    if (on && me && game) training = game.open({ name: me.name, color: me.color }, { map: room && "map" in room.settings ? String(room.settings.map) : "", close: () => train(false) });
    drawArt();
  };
  const drawArt = () => {
    const g = GAMES[artFor as keyof typeof GAMES];
    art.classList.toggle("training", !!training);
    const toggle = (text: string, on: boolean) => h("button", { class: "btn", on: { click: () => train(on) } }, text);
    if (training) return art.replaceChildren(h("div", { class: "room-practice" }, training.el), h("div", { class: "room-art-text row" }, h("span", {}, "Entraînement, en attendant les autres."), toggle("Fermer", false)));
    art.replaceChildren(poster(g.id), h("div", { class: "room-art-text" }, h("strong", {}, g.name), h("span", {}, g.tagline), ...(PRACTICE[g.id] ? [toggle("S'entraîner en attendant", true)] : [])));
  };
  const controls = new Map<string, (v: unknown, enabled: boolean) => void>();
  const fields = new Map<string, HTMLElement>();
  /** Ce que j'ai vu à la mise à jour d'avant, pour savoir ce qui a fait sauter mon « prêt ». */
  let seen: Seen | null = null;
  let notice = "";
  let moved = new Set<string>();

  const art = h("div", { class: "room-art" });
  const name = h("input", { class: "room-name", attrs: { maxlength: 40, "aria-label": "Nom de la salle", title: "Renommer la salle" } });
  const status = h("p", { class: "muted" });
  const picker = h("div", { class: "segmented" });
  const settings = h("div", { class: "settings" });
  const players = h("ul", { class: "players" });
  const code = h("button", { class: "room-code", attrs: { title: "Copier le lien d'invitation" } });
  const copied = h("span", { class: "muted small" }, "Clique le code pour copier le lien.");
  const link = h("input", { class: "salon-link", attrs: { readonly: true, "aria-label": "Lien d'invitation de la salle" } });
  const tools = doorTools(shell);
  const invite = h("div", { class: "room-invite" }, h("h2", {}, "Inviter"), code, copied, link, tools.el);
  /** Un compte a sa couleur préférée ; un invité choisit ici. */
  const colors = h("div", { class: "colors", attrs: { role: "radiogroup", "aria-label": "Ta couleur" } });
  const myColor = h("div", { class: "my-color" }, h("h3", {}, "Ta couleur"), colors);
  let colorsFor = "";
  let playersFor = "";
  const readyBtn = h("button", { class: "btn primary big" });
  const startBtn = h("button", { class: "btn primary big" }, "Lancer la partie");
  const waiting = h("p", { class: "muted" });

  const rename = () => {
    const n = name.value.trim();
    if (n && room && n !== room.name) shell.act({ t: "room.rename", name: n });
  };
  name.addEventListener("blur", rename);
  name.addEventListener("keydown", (e) => e.key === "Enter" && name.blur());
  link.addEventListener("focus", () => link.select());
  let restore = 0;
  code.addEventListener("click", () => {
    if (!room) return;
    const say = (t: string) => {
      copied.textContent = t;
      clearTimeout(restore);
      restore = window.setTimeout(() => (copied.textContent = "Clique le code pour copier le lien."), 1800);
    };
    navigator.clipboard?.writeText(link.value).then(() => say("Lien copié, envoie-le à tes potes."), () => link.focus());
    if (!navigator.clipboard) link.focus();
  });
  readyBtn.addEventListener("click", () => {
    const me = shell.me();
    if (me) shell.act({ t: "room.ready", ready: !readyNow(shell.state(), me.id, me.ready) });
  });
  startBtn.addEventListener("click", () => shell.act({ t: "room.start" }));
  const leave = h("button", { class: "link" }, "Quitter la salle");
  leave.addEventListener("click", () => {
    const alone = !room || room.players.length + room.waiting.length < 2;
    const effect = !shell.me()?.host
      ? "Tu pourras revenir avec le lien."
      : alone
        ? "Tu es seul : la salle ferme et son lien ne marchera plus."
        : "Les autres restent. Un autre administrateur présent prend la suite ; sinon la salle attend qu'un administrateur revienne.";
    shell.confirm("Quitter la salle ?", effect, "Quitter", () => shell.act({ t: "room.leave" }));
  });

  return {
    el: h(
      "section",
      { class: "room" },
      art,
      h(
        "div",
        { class: "room-side" },
        h("header", {}, name, status),
        h(
          "div",
          { class: "room-cols" },
          h("div", { class: "room-people" }, h("h2", {}, "À table"), players, myColor, shell.carrierSlot, invite),
          h("div", { class: "room-rules" }, h("h2", {}, "Règles de la partie"), picker, settings),
        ),
        h("footer", {}, leave, waiting, readyBtn, startBtn),
      ),
    ),
    destroy: () => (clearTimeout(restore), training?.destroy()),
    update: (s) => {
      room = s.room;
      if (!room) return;
      const me = shell.me();
      const isHost = me?.host ?? false;
      name.readOnly = !isHost;
      if (document.activeElement !== name) name.value = room.name;
      const max = (room.settings as { maxPlayers: number }).maxPlayers;
      const watching = room.spectators.length ? `, ${room.spectators.length} observateur${room.spectators.length > 1 ? "s" : ""}` : "";
      status.textContent = `${room.players.length} sur ${max} joueurs${watching}`;
      link.value = `${location.origin}/#salon=${room.salon}`;
      // Le lien n'est donné qu'à qui peut mener la salle.
      invite.hidden = !room.salon;
      tools.el.hidden = !isHost;
      tools.update(room);
      const mine = s.guest ? room.players.find((p) => p.id === s.playerId)?.color : undefined;
      const taken = room.players.filter((p) => p.id !== s.playerId).map((p) => p.color);
      const palette = mine === undefined ? "" : `${mine}:${taken.join()}`;
      if (palette !== colorsFor) {
        colorsFor = palette;
        colors.replaceChildren(
          ...(mine === undefined ? [] : PLAYER_COLORS).filter((c) => !taken.includes(c)).map((c) => {
            const input = h("input", { attrs: { type: "radio", name: "couleur", checked: c === mine, "aria-label": COLOR_NAMES[PLAYER_COLORS.indexOf(c)]! }, on: { change: () => shell.act({ t: "room.color", color: c }) } });
            const face = h("span");
            face.style.backgroundColor = hex(c);
            return h("label", {}, input, face);
          }),
        );
      }
      myColor.hidden = mine === undefined;
      if (code.textContent !== room.code) code.textContent = room.code;

      // Choix du jeu (hôte), affiché tout de suite.
      const pending = [...s.pending].reverse().find((p) => p.action.t === "room.game");
      const shown = pending?.action.t === "room.game" ? pending.action.game : room.game;
      if (artFor !== shown) {
        artFor = shown;
        // La première fois, l'entraînement s'ouvre tout seul : on découvre les touches avant le combat.
        train(!FAST && PRACTICE[shown]?.ready() === false);
      }
      // Le jeu le plus lourd arrive pendant qu'on attend les autres, avec le lieu choisi et lui seul.
      const place = shown === "theheist" && room.game === shown && "map" in room.settings ? room.settings.map : "";
      if (place && placeFor !== place) {
        placeFor = place;
        void import("../games/theheist/preload.js").then((m) => m.preload(place)).catch(() => {});
      }
      picker.replaceChildren(
        ...GAME_IDS.map((id) => h("button", { class: id === shown ? "seg active" : "seg", attrs: { disabled: !isHost, "data-game": id }, on: { click: () => shell.act({ t: "room.game", game: id }) } }, GAMES[id].name)),
      );
      const key = `${room.game}:${isHost}`;
      if (key !== fieldsFor) {
        fieldsFor = key;
        controls.clear();
        fields.clear();
        clear(settings);
        for (const f of SETTINGS_FIELDS[room.game]) {
          const [el, set] = settingControl(f, (k, value) => shell.act({ t: "room.settings", settings: { [k]: value } }));
          controls.set(f.key, set);
          fields.set(f.key, el);
          settings.append(el);
        }
      }
      const values = settingsNow(room.settings, s) as Record<string, unknown>;
      for (const [k, set] of controls) set(values[k], isHost);
      const cash = fields.get("bankCash");
      if (cash) cash.hidden = values.bankMode !== "custom";

      // Mon « prêt » a sauté : on dit pourquoi, et l'on entoure ce qui a changé jusqu'à ce que je confirme.
      const now: Seen = { game: room.game, settings: room.settings, ready: !!room.players.find((p) => p.id === me?.id)?.ready };
      const lost = isHost ? null : unready(seen, now);
      if (lost) {
        notice = lost.game ? "L'hôte a changé de jeu, confirme que tu es prêt." : "L'hôte a changé une règle, confirme que tu es prêt.";
        moved = new Set(lost.keys);
      } else if (notice && seen) for (const k of changed(seen, now)) moved.add(k);
      if (isHost || now.ready) (notice = ""), moved.clear();
      seen = now;
      for (const [k, el] of fields) el.classList.toggle("changed", moved.has(k));

      // Refaite seulement si elle change, ping mis à part : un bouton remplacé sous la souris perdrait le clic.
      const list = JSON.stringify([steady(room), room.waiting, isHost, me && readyNow(s, me.id, me.ready)]);
      if (list !== playersFor) {
        playersFor = list;
        players.replaceChildren(
          ...room.players.map((p) => {
            const ready = p.host || readyNow(s, p.id, p.ready);
            const state = !p.connected ? "reconnexion…" : p.host ? "hôte" : ready ? "prêt" : "pas encore prêt";
            return h(
              "li",
              { class: `${p.connected ? "" : "away"}${p.id === me?.id ? " me" : ""}` },
              dot(p.color),
              h("span", { class: "pname" }, p.name),
              p.id === me?.id ? youTag() : null,
              p.guest ? h("span", { class: "tag" }, GUEST_TAG) : null,
              h("span", { class: ready && p.connected ? "ok state" : "muted state" }, state),
              isHost && p.id !== me?.id ? kickButton(shell, p) : null,
            );
          }),
          ...room.waiting.map((p) => h("li", { class: p.connected ? "" : "away" }, h("span", { class: "pname" }, p.name), p.id === me?.id ? youTag() : null, p.guest ? h("span", { class: "tag" }, GUEST_TAG) : null, h("span", { class: "muted state" }, p.host ? "hôte" : "attend une place"), isHost && !p.host ? kickButton(shell, p) : null)),
        );
      }
      const min = GAMES[room.game].minPlayers;
      const late = room.players.filter((p) => !p.host && !readyNow(s, p.id, p.ready)).map((p) => p.name);
      const enough = room.players.length >= min;
      readyBtn.hidden = isHost;
      if (me) readyBtn.textContent = readyNow(s, me.id, me.ready) ? "Finalement, attends" : "Je suis prêt";
      startBtn.hidden = !isHost;
      startBtn.disabled = late.length > 0 || !enough;
      waiting.textContent = notice || (!enough ? `Il faut au moins ${min} joueurs.` : late.length ? `On attend ${late.join(", ")}.` : isHost ? "Tout le monde est prêt." : "L'hôte lance la partie.");
      waiting.classList.toggle("warn", !!notice);
      const away = awaitingHost(room, "La partie se lancera");
      if (away && !isHost && !notice) waiting.textContent = away;
    },
  };
}

/** Mon « prêt » tel qu'il sera une fois mes actions en vol confirmées. */
function readyNow(s: ClientState | null, id: string, server: boolean): boolean {
  if (!s || id !== s.playerId) return server;
  const last = [...s.pending].reverse().find((p) => p.action.t === "room.ready");
  return last?.action.t === "room.ready" ? last.action.ready : server;
}

function settingsNow(base: AnySettings, s: ClientState): AnySettings {
  let out = { ...base } as Record<string, unknown>;
  for (const p of s.pending) if (p.action.t === "room.settings") out = { ...out, ...p.action.settings };
  return out as AnySettings;
}

