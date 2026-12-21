import { GAMES, type ActionInput, type AdminView } from "@tripot/shared";
import { append, clear, h } from "./dom.js";
import type { Shell } from "./screen.js";

/* Panneau d'administration : salles, invitations, journal. Toute action demande confirmation. */

export class AdminPanel {
  readonly el = h("aside", { class: "admin", attrs: { hidden: true, "aria-label": "Administration" } });

  constructor(private readonly shell: Shell) {}

  toggle(): void {
    this.el.hidden = !this.el.hidden;
    if (!this.el.hidden) this.shell.act({ t: "admin.list" });
  }

  private ask(label: string, title: string, body: string, ok: string, action: ActionInput, danger = false): HTMLElement {
    return h("button", { class: danger ? "link danger" : "link", on: { click: () => this.shell.confirm(title, body, ok, () => this.shell.act(action)) } }, label);
  }

  private room(r: AdminView["rooms"][number]): HTMLElement {
    const playing = r.phase === "playing";
    const where = `${r.name} (${r.code})`;
    return h(
      "li",
      {},
      h("p", {}, h("strong", {}, r.name), h("code", {}, r.code), h("span", { class: "muted" }, `${GAMES[r.game].name}, ${playing ? (r.paused ? "en pause" : "en partie") : "en attente"}`)),
      h(
        "ul",
        {},
        ...r.players.map((p) =>
          h("li", {}, h("span", {}, p.name), h("span", { class: "muted" }, [p.host ? "hôte" : "", p.connected ? "" : "absent"].filter(Boolean).join(", ")), this.ask("Expulser", "Expulser ce joueur ?", `${p.name} sera retiré de ${where}.`, "Expulser", { t: "admin.kick", code: r.code, player: p.id }, true)),
        ),
      ),
      h(
        "p",
        { class: "admin-actions" },
        playing ? h("button", { class: "link", on: { click: () => ((this.el.hidden = true), this.shell.act({ t: "room.watch", code: r.code })) } }, "Observer") : null,
        playing ? this.ask(r.paused ? "Reprendre" : "Mettre en pause", r.paused ? "Reprendre la partie ?" : "Mettre en pause ?", `Salle ${where}.`, r.paused ? "Reprendre" : "Mettre en pause", { t: "admin.pause", code: r.code, paused: !r.paused }) : null,
        this.ask("Nouveau lien", "Changer le lien ?", "L'ancien lien d'invitation de cette salle ne marchera plus.", "Changer", { t: "admin.relink", code: r.code }),
        playing ? this.ask("Arrêter la partie", "Arrêter la partie ?", `La partie de ${where} est perdue ; les joueurs reviennent dans la salle.`, "Arrêter", { t: "admin.end", code: r.code }, true) : null,
        this.ask("Supprimer", "Supprimer la salle ?", `${where} disparaît, ses joueurs reviennent à l'accueil.`, "Supprimer", { t: "admin.delete", code: r.code }, true),
      ),
    );
  }

  render(data: AdminView): void {
    if (this.el.hidden) return;
    const date = (t: number | string) => new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    clear(this.el);
    append(this.el, [
      h("header", {}, h("h1", {}, "Administration"), h("button", { class: "link", on: { click: () => (this.el.hidden = true) } }, "Fermer")),
      h("h2", {}, "Salles"),
      data.rooms.length ? h("ul", { class: "admin-rooms" }, ...data.rooms.map((r) => this.room(r))) : h("p", { class: "muted" }, "Aucune salle ouverte."),
      h("h2", {}, "Invitations"),
      h(
        "ul",
        { class: "admin-invites" },
        ...data.invites
          .filter((i) => !i.revoked)
          .map((i) => h("li", {}, h("span", {}, i.label), h("span", { class: "muted" }, new Date(i.createdAt).toLocaleDateString("fr-FR")), this.ask("Révoquer", "Révoquer cette invitation ?", `« ${i.label} » ne pourra plus se connecter ; ses sessions sont coupées.`, "Révoquer", { t: "admin.revoke", invite: i.id }, true))),
      ),
      h("h2", {}, "Journal"),
      data.audit.length ? null : h("p", { class: "muted" }, "Rien pour l'instant."),
      h("ol", { class: "admin-audit" }, ...data.audit.map((e) => h("li", { class: e.ok ? "" : "ko" }, h("time", {}, date(e.at)), h("span", {}, `${e.action} ${e.target}${e.ok ? "" : ", refusé"}`), h("span", { class: "muted" }, e.admin.split(" (")[0]!)))),
    ]);
  }
}
