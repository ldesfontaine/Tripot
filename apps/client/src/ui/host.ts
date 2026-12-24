import type { RoomView } from "@tripot/shared";
import { dot, h } from "./dom.js";
import { nameIn } from "./hosting.js";
import type { MenuPart } from "./menu.js";
import type { Shell } from "./screen.js";
import { youTag } from "./you.js";

/* Ce que l'hôte fait de sa salle : le lien, la porte, les expulsions, la fermeture, et rendre sa place à quelqu'un. */

export const GUEST_TAG = "invité";

/** Les joueurs sans leur ping, qui bouge sans cesse : de quoi savoir s'il faut refaire une liste où l'on clique. */
export const steady = (room: RoomView) => room.players.map((p) => ({ ...p, ping: null }));

export const hostOf = (room: RoomView) => [...room.players, ...room.waiting].find((p) => p.host) ?? null;

/** Ce que les autres attendent quand l'hôte n'est pas là ; vide s'il est là. `then` : ce qui suivra son retour. */
export function awaitingHost(room: RoomView, then: string): string {
  const host = hostOf(room);
  if (!host) return `Il n'y a plus d'hôte dans la salle. ${then} quand un administrateur reviendra.`;
  return host.connected ? "" : `${host.name} est absent. ${then} à son retour.`;
}

export const kickButton = (shell: Shell, p: { id: string; name: string; guest: boolean }): HTMLElement =>
  h(
    "button",
    {
      class: "link danger kick",
      on: {
        click: () =>
          shell.confirm(
            `Expulser ${p.name} ?`,
            p.guest ? "Ce navigateur ne pourra plus revenir dans cette salle. Avec le lien et un autre navigateur, il pourrait se représenter : change aussi le lien, ou ferme la porte." : "Ce compte ne pourra plus revenir dans cette salle.",
            "Expulser",
            () => shell.act({ t: "room.kick", player: p.id }),
          ),
      },
    },
    "Expulser",
  );

/** Porte et lien, dans la salle d'attente comme pendant une partie. */
export function doorTools(shell: Shell): { el: HTMLElement; update: (room: RoomView) => void } {
  let closed = false;
  const door = h("button", { class: "switch", attrs: { role: "switch", "aria-label": "Laisser entrer de nouveaux invités" }, on: { click: () => shell.act({ t: "room.door", closed: !closed }) } });
  const relink = h("button", { class: "link", attrs: { title: "L'ancien lien ne marchera plus. Ceux qui sont là restent." } }, "Changer de lien");
  relink.addEventListener("click", () =>
    shell.confirm("Changer le lien ?", "L'ancien lien ne marchera plus. Ceux qui sont déjà dans la salle restent, et reviennent sans lien s'ils sont coupés.", "Changer", () => shell.act({ t: "room.relink" })),
  );
  const close = h("button", { class: "link danger" }, "Fermer la salle");
  close.addEventListener("click", () =>
    shell.confirm("Fermer la salle ?", "Tout le monde sort, la partie en cours est perdue et le lien cesse de marcher.", "Fermer la salle", () => shell.act({ t: "room.close" })),
  );
  return {
    el: h("div", { class: "door-tools" }, h("div", { class: "field" }, h("span", { class: "field-label" }, "Laisser entrer de nouveaux invités"), door), h("div", { class: "row" }, relink, close)),
    update(room) {
      closed = room.closed;
      door.setAttribute("aria-checked", String(!closed));
    },
  };
}

/** Copier le lien d'invitation ; refusé par le navigateur, il se montre à copier à la main. */
function copyLink(link: HTMLInputElement, b: HTMLElement): void {
  link.select();
  navigator.clipboard?.writeText(link.value).then(() => {
    b.textContent = "Lien copié";
    setTimeout(() => (b.textContent = "Copier le lien"), 1500);
  }, () => {});
}

const linkField = (): HTMLInputElement => {
  const link = h("input", { class: "salon-link", attrs: { readonly: true, "aria-label": "Lien d'invitation de la salle" } });
  link.addEventListener("focus", () => link.select());
  return link;
};

/** La salle en bref, à côté de la liste du menu : qui est là, le ping de chacun, qui héberge, et le lien pour inviter. */
export function roomCard(shell: Shell): MenuPart {
  const people = h("ul", { class: "menu-people" });
  const name = h("h2", {});
  const where = h("p", { class: "muted" });
  const link = linkField();
  const copy = h("button", { class: "btn small", attrs: { type: "button" } }, "Copier le lien");
  copy.addEventListener("click", () => copyLink(link, copy));
  const invite = h("div", { class: "menu-invite" }, h("h2", {}, "Inviter"), link, copy);
  let key = "";
  return {
    el: h("aside", { class: "menu-room" }, name, people, where, invite),
    update() {
      const room = shell.state()?.room;
      if (!room) return;
      const next = JSON.stringify([room.name, room.players, room.waiting, room.spectators, room.salon, room.carry?.by]);
      if (next === key) return;
      key = next;
      name.textContent = room.name;
      const me = shell.state()?.playerId;
      const row = (p: RoomView["waiting"][number], color: number | null, right: string) =>
        h("li", { class: p.connected ? "" : "away" }, color === null ? h("span", {}) : dot(color), h("span", { class: "pname" }, p.name), p.id === me ? youTag() : p.host ? h("span", { class: "muted" }, "hôte") : h("span", {}), h("span", { class: "ms" }, p.connected ? right : "absent"));
      people.replaceChildren(
        ...room.players.map((p) => row(p, p.color, p.ping === null ? "" : `${p.ping} ms`)),
        ...room.waiting.map((p) => row(p, null, "attend")),
        ...room.spectators.map((p) => row({ ...p, connected: true, host: false, guest: false }, null, "observe")),
      );
      where.textContent = !room.carry?.by ? "" : room.carry.by === me ? "Ton ordinateur fait tourner la partie : garde Tripot ouvert." : `${nameIn(room, room.carry.by)} héberge la partie.`;
      where.hidden = !where.textContent;
      invite.hidden = !room.salon;
      link.value = `${location.origin}/#salon=${room.salon}`;
    },
  };
}

/** La salle, pour qui la mène : expulser, choisir qui héberge, inviter, ouvrir ou fermer. */
export function roomPage(shell: Shell): MenuPart {
  const people = h("ul", { class: "players" });
  const link = linkField();
  const copy = h("button", { class: "btn small", attrs: { type: "button" } }, "Copier le lien");
  copy.addEventListener("click", () => copyLink(link, copy));
  const tools = doorTools(shell);
  const end = h("button", { class: "link danger" }, "Arrêter la partie");
  end.addEventListener("click", () => shell.confirm("Arrêter la partie ?", "Tout le monde revient dans la salle, et ceux qui attendent prennent place.", "Arrêter", () => shell.act({ t: "room.end" })));
  let key = "";
  return {
    el: h("div", { class: "host-panel" }, h("section", {}, h("h2", {}, "Joueurs"), people), shell.carrierSlot, h("section", {}, h("h2", {}, "Inviter"), h("div", { class: "row" }, link, copy), tools.el, h("p", {}, end))),
    update() {
      const room = shell.state()?.room;
      if (!room) return;
      const next = JSON.stringify([steady(room), room.waiting, room.salon, room.closed]);
      if (next === key) return;
      key = next;
      link.value = `${location.origin}/#salon=${room.salon}`;
      tools.update(room);
      const row = (p: RoomView["waiting"][number], state: string) =>
        h("li", { class: p.connected ? "" : "away" }, h("span", { class: "pname" }, p.name), p.id === shell.state()?.playerId ? youTag() : null, h("span", { class: "muted" }, [p.guest ? GUEST_TAG : "", state, p.connected ? "" : "absent"].filter(Boolean).join(", ")), p.host ? h("span") : kickButton(shell, p));
      people.replaceChildren(...room.players.map((p) => row(p, p.host ? "hôte" : "")), ...room.waiting.map((p) => row(p, p.host ? "hôte" : "attend la prochaine partie")));
    },
  };
}

/** Demandes de reprise : elles s'affichent où que soit l'hôte, partie comprise, jusqu'à sa réponse. */
export class ClaimCards {
  readonly el = h("aside", { class: "claims", attrs: { "aria-live": "assertive", "aria-label": "Demandes de reprise" } });
  private key = "";

  constructor(private readonly shell: Shell) {}

  update(room: RoomView | null): void {
    const claims = room?.claims ?? [];
    const key = JSON.stringify(claims);
    if (key === this.key) return;
    this.key = key;
    const answer = (claim: string, ok: boolean) => this.shell.act({ t: "room.admit", claim, ok });
    this.el.replaceChildren(
      ...claims.map((c) =>
        h(
          "div",
          { class: "claim" },
          h("strong", {}, `Quelqu'un demande la place de ${c.name}`),
          h("p", {}, `Depuis un autre navigateur. Vérifie que c'est bien ${c.name}, par un message ou un appel : accepter lui donne tout son jeu.`),
          h("div", { class: "row end" }, h("button", { class: "btn", on: { click: () => answer(c.id, false) } }, "Refuser"), h("button", { class: "btn primary", on: { click: () => answer(c.id, true) } }, "Accepter")),
        ),
      ),
    );
  }
}
