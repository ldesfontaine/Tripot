import { GAMES, type CarryView, type GameId, type GroupPing, type RoomView } from "@tripot/shared";
import "../styles/carrier.css";
import type { ClientState } from "../net/client.js";
import { h } from "./dom.js";
import type { Shell } from "./screen.js";
import { youTag } from "./you.js";

/*
 * Qui héberge la partie : le serveur, ou un joueur. Le même tableau dans la salle de chaque jeu et en partie, pour l'hôte de la salle. Les liaisons
 * directes elles-mêmes sont dans carrier.ts, chargé seulement quand le site les permet.
 */

/** Ce que l'hôte doit savoir du jeu avant de le confier. */
const WARNING: Record<GameId, string> = {
  thestick: "",
  theheist: "Celui qui héberge pourrait voir où est tout le monde et où est l'objet à voler. Celui qui prendrait la suite aussi.",
  monoflop: "Celui qui héberge pourrait lire les cartes à venir.",
  "jour-de-paie": "Celui qui héberge pourrait lire les cartes à venir.",
};

export const nameIn = (room: RoomView, id: string): string => (id === "" ? "Serveur" : (room.players.find((p) => p.id === id)?.name ?? "?"));
/** Le plus loin ne se dit que s'il est vraiment plus loin que les autres. */
const range = (p: GroupPing | undefined) => (!p ? "–" : p.worst <= p.mean * 1.2 + 5 ? `${p.mean} ms` : `${p.mean} à ${p.worst} ms`);

export class HostingPart {
  private drawn = "";
  private readonly cells = new Map<string, readonly [HTMLElement, HTMLElement]>();

  constructor(
    private readonly shell: Shell,
    private readonly el: HTMLElement,
  ) {}

  update(s: ClientState | null): void {
    const room = s?.room ?? null;
    const c = room?.carry ?? null;
    const host = !!s && !!room && (this.shell.me()?.host ?? false);
    // Un hôte sans droit sur le site n'a rien à choisir tant que c'est fermé.
    this.el.hidden = !host || (!c && !s?.admin);
    if (!room || this.el.hidden) return void (this.drawn = "");
    // Les pings bougent sans cesse : ils changent sur place. Un bouton refait sous la souris perdrait le clic.
    const shape = c && [c.by, c.chosen, c.trying, c.note, Object.keys(c.pings).some((id) => id !== "")];
    const key = JSON.stringify([shape, room.game, room.phase, room.players.map((p) => [p.id, p.name, p.connected])]);
    if (key === this.drawn) return this.pings(room, c);
    this.drawn = key;
    const focus = this.el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.who : undefined;
    this.el.replaceChildren(h("h2", {}, "Qui héberge la partie"), ...this.status(room, c), this.table(room, c, s!.playerId ?? ""), ...this.foot(c));
    if (focus !== undefined) this.el.querySelector<HTMLElement>(`[data-who="${focus}"]`)?.focus();
    this.pings(room, c);
  }

  /** Les deux chiffres de chaque ligne : le ping de ce joueur, et celui des autres s'il héberge. */
  private pings(room: RoomView, c: CarryView | null): void {
    if (!c) return;
    for (const [id, [own, group]] of this.cells) {
      const p = room.players.find((x) => x.id === id);
      const texts = id === "" ? ["", range(c.pings[""])] : !p?.connected ? ["absent", ""] : [p.ping === null ? "–" : `${p.ping} ms`, range(c.pings[id])];
      if (own.textContent !== texts[0]) own.textContent = texts[0]!;
      if (group.textContent !== texts[1]) group.textContent = texts[1]!;
    }
  }

  private status(room: RoomView, c: CarryView | null): HTMLElement[] {
    if (!c) return [];
    const waiting = c.trying?.waiting.map((id) => nameIn(room, id)) ?? [];
    const text = !c.trying ? c.note : waiting.length ? `En attente de l'accord de ${waiting.join(", ")}.` : "Liaison directe en cours d'essai.";
    return text ? [h("p", { class: "carrier-status", attrs: { role: "status" } }, text)] : [];
  }

  private table(room: RoomView, c: CarryView | null, me: string): HTMLElement {
    const picked = !c ? "" : (c.trying?.who ?? (room.phase === "playing" ? c.by : c.chosen));
    const pick = (who: string) => {
      const go = () => this.shell.act({ t: "room.carrier", who });
      if (!who || !WARNING[room.game]) return go();
      this.shell.confirm(`${nameIn(room, who)} héberge ${GAMES[room.game].name} ?`, WARNING[room.game], "Choisir", go);
    };
    this.cells.clear();
    const row = (id: string, off: boolean) => {
      const on = id === picked;
      const ms = [h("span", { class: "host-ms" }), h("span", { class: "host-ms" })] as const;
      if (c) this.cells.set(id, ms);
      return h(
        "button",
        { class: "host-row", attrs: { type: "button", role: "radio", "aria-checked": String(on), "data-who": id, disabled: off }, on: { click: () => !on && pick(id) } },
        h("span", { class: "host-name" }, nameIn(room, id), id === me ? youTag() : null),
        ...(c ? ms : []),
      );
    };
    return h(
      "div",
      { class: "host-table", attrs: { role: "radiogroup", "aria-label": "Qui héberge la partie" } },
      c ? h("div", { class: "host-row host-head", attrs: { "aria-hidden": true } }, h("span", {}), h("span", { class: "host-ms", attrs: { title: "Ping de ce joueur en ce moment" } }, "Ping"), h("span", { class: "host-ms", attrs: { title: "Ping des autres joueurs si c'est lui qui héberge : en moyenne, puis pour le plus loin" } }, "S'il héberge")) : null,
      row("", false),
      // Fermé sur ce site : il n'y a que le serveur, et de quoi ouvrir le choix.
      ...(c ? room.players.map((p) => row(p.id, !p.connected)) : []),
    );
  }

  private foot(c: CarryView | null): HTMLElement[] {
    if (!c) {
      const open = () =>
        this.shell.confirm("Laisser les joueurs héberger ?", "Pour toutes les salles du site. Leurs ordinateurs se relient directement : chacun donne d'abord son accord, et pourra voir l'adresse IP des autres.", "Autoriser", () => this.shell.act({ t: "admin.site", carry: true }));
      return [h("button", { class: "link", attrs: { type: "button" }, on: { click: open } }, "Laisser un joueur héberger")];
    }
    const known = Object.keys(c.pings).some((id) => id !== "");
    if (known) return [];
    return [h("button", { class: "link", attrs: { type: "button", title: "Chaque joueur doit d'abord accepter une liaison directe." }, on: { click: () => this.shell.act({ t: "room.measure" }) } }, "Mesurer les pings entre joueurs")];
  }
}
