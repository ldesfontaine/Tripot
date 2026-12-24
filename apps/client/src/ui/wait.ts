import { GAMES } from "@tripot/shared";
import { h } from "./dom.js";
import { GUEST_TAG, awaitingHost, hostOf } from "./host.js";
import { poster } from "./home.js";
import type { Screen, Shell } from "./screen.js";
import { youTag } from "./you.js";

/* Dans la salle, mais pas à table : une partie est en cours, ou toutes les chaises sont prises. */

export function waitScreen(shell: Shell): Screen {
  const art = h("div", { class: "room-art" });
  const title = h("h1", {});
  const text = h("p", {});
  const note = h("p", { class: "muted" });
  const people = h("ul", { class: "players" });
  const leave = h("button", { class: "link", on: { click: () => shell.confirm("Quitter la salle ?", "Tu pourras revenir avec le lien.", "Quitter", () => shell.act({ t: "room.leave" })) } }, "Quitter la salle");
  let game = "";
  return {
    el: h("section", { class: "room" }, art, h("div", { class: "room-side wait" }, h("header", {}, title, text), h("div", { class: "room-people" }, h("h2", {}, "Dans la salle"), people, note), h("footer", {}, leave))),
    update: ({ room, playerId }) => {
      if (!room) return;
      if (game !== room.game) {
        game = room.game;
        art.replaceChildren(poster(room.game));
      }
      const playing = room.phase === "playing";
      title.textContent = playing ? "Une partie est en cours" : "La table est pleine";
      text.textContent = playing ? `Ils jouent à ${GAMES[room.game].name} sans toi, mais ta place est gardée : tu seras à la prochaine partie, sans rien faire.` : "Tu prends la première place qui se libère, sans rien faire.";
      note.textContent = awaitingHost(room, playing ? "La prochaine partie se lancera" : "La partie se lancera");
      const host = hostOf(room);
      const row = (p: { id: string; name: string; connected: boolean; guest: boolean }, state: string) =>
        h("li", { class: `${p.connected ? "" : "away"}${p.id === playerId ? " me" : ""}` }, h("span", { class: "pname" }, p.name), p.id === playerId ? youTag() : null, h("span", { class: "muted" }, [p.id === host?.id ? "hôte" : "", p.guest ? GUEST_TAG : "", p.connected ? state : "absent"].filter(Boolean).join(", ")));
      people.replaceChildren(...room.players.map((p) => row(p, playing ? "joue" : "à table")), ...room.waiting.map((p) => row(p, "attend")));
    },
  };
}
