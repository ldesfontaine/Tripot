import type { RoomView } from "@tripot/shared";
import { h } from "./dom.js";
import { modal } from "./kit.js";
import type { Shell } from "./screen.js";

/* Ce que l'hôte fait de sa salle : le lien, la porte, les expulsions, la fermeture, et rendre sa place à quelqu'un. */

export const GUEST_TAG = "invité";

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
      class: "link danger",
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

/** La salle, vue par l'hôte pendant une partie. */
export class HostPanel {
  private shut: (() => void) | null = null;
  private refresh: ((room: RoomView) => void) | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly shell: Shell,
  ) {}

  open(): void {
    const people = h("ul", { class: "players" });
    const link = h("input", { class: "salon-link", attrs: { readonly: true, "aria-label": "Lien d'invitation de la salle" } });
    link.addEventListener("focus", () => link.select());
    const tools = doorTools(this.shell);
    const end = h("button", { class: "link danger" }, "Arrêter la partie");
    end.addEventListener("click", () => this.shell.confirm("Arrêter la partie ?", "Tout le monde revient dans la salle, et ceux qui attendent prennent place.", "Arrêter", () => this.shell.act({ t: "room.end" })));
    let key = "";
    this.refresh = (room) => {
      const next = JSON.stringify([room.players, room.waiting, room.salon, room.closed]);
      if (next === key) return;
      key = next;
      link.value = `${location.origin}/#salon=${room.salon}`;
      tools.update(room);
      const row = (p: RoomView["waiting"][number], state: string) =>
        h("li", { class: p.connected ? "" : "away" }, h("span", { class: "pname" }, p.name), h("span", { class: "muted" }, [p.guest ? GUEST_TAG : "", state, p.connected ? "" : "absent"].filter(Boolean).join(", ")), p.host ? h("span") : kickButton(this.shell, p));
      people.replaceChildren(...room.players.map((p) => row(p, p.host ? "hôte" : "")), ...room.waiting.map((p) => row(p, p.host ? "hôte" : "attend la prochaine partie")));
    };
    this.shut = modal(
      this.root,
      "host-panel",
      [h("header", {}, h("h1", {}, "La salle"), h("button", { class: "link", on: { click: () => this.close() } }, "Fermer")), people, h("h2", {}, "Inviter"), link, tools.el, h("p", {}, end)],
      () => ((this.shut = null), (this.refresh = null)),
    );
    this.update(this.shell.state()?.room ?? null);
  }

  close(): void {
    this.shut?.();
  }

  update(room: RoomView | null): void {
    if (!room || room.phase !== "playing" || !this.shell.me()?.host) return this.close();
    this.refresh?.(room);
  }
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
