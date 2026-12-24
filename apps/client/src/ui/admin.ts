import { GAMES, type ActionInput, type AdminView } from "@tripot/shared";
import type { SentLink } from "../net/client.js";
import { append, h } from "./dom.js";
import type { Shell } from "./screen.js";

/* Panneau d'administration : salles, comptes, invitations, journal. Ce qui coupe quelqu'un demande confirmation. */

const ACTIONS: Record<string, string> = {
  "admin.pause": "pause ou reprise",
  "admin.end": "partie arrêtée",
  "admin.delete": "salle supprimée",
  "admin.kick": "joueur expulsé",
  "admin.relink": "nouveau lien de salle",
  "admin.invite": "invitation créée",
  "admin.revoke": "lien annulé",
  "admin.disable": "accès changé",
  "admin.erase": "compte supprimé",
  "admin.reset": "lien de mot de passe",
  "admin.logout": "déconnexion partout",
  "admin.site": "réglage du site",
  "room.relink": "nouveau lien de salle (hôte)",
  "room.door": "porte de la salle (hôte)",
  "room.kick": "joueur expulsé (hôte)",
  "room.admit": "demande de reprise (hôte)",
  "room.close": "salle fermée (hôte)",
};

const when = (t: number | string) => new Date(t).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export class AdminPanel {
  readonly el = h("aside", { class: "admin", attrs: { hidden: true, "aria-label": "Administration" } });
  private readonly alarm = h("p", { class: "admin-alarm", attrs: { role: "alert", hidden: true } });
  private readonly rooms = h("div");
  private readonly accounts = h("ul", { class: "admin-list" });
  private readonly link = h("div", { class: "admin-link", attrs: { role: "status", hidden: true } });
  /** Pour le mot de passe de qui, si c'en est un. */
  private linkFor: string | null = null;
  private readonly invites = h("ul", { class: "admin-list" });
  private readonly audit = h("ol", { class: "admin-audit" });
  private readonly carry = h("button", { class: "switch", attrs: { role: "switch", "aria-label": "Laisser les joueurs héberger" } });

  constructor(private readonly shell: Shell) {
    const name = h("input", { attrs: { placeholder: "Prénom ou pseudo", maxlength: 16, autocomplete: "off", "aria-label": "Qui veux-tu inviter ?" } });
    // Un compte sert à ouvrir des salles : administrateur par défaut. Les joueurs n'en ont pas besoin.
    const ordinary = h("input", { attrs: { type: "checkbox" } });
    const invite = (e: Event) => {
      e.preventDefault();
      const label = name.value.trim();
      const create = (admin: boolean) => {
        shell.act({ t: "admin.invite", label, admin });
        name.value = "";
        ordinary.checked = false;
      };
      if (ordinary.checked) return create(false);
      shell.confirm(`Donner l'administration à ${label || "cette personne"} ?`, "Un administrateur ouvre et mène les salles, gère les comptes et peut inviter d'autres administrateurs. Cela ne se retire ensuite que depuis la console du serveur.", "Créer le lien", () => create(true));
    };
    this.carry.addEventListener("click", () => {
      const on = this.carry.getAttribute("aria-checked") !== "true";
      this.shell.act({ t: "admin.site", carry: on });
    });
    append(this.el, [
      h("header", {}, h("h1", {}, "Administration"), h("button", { class: "link", on: { click: () => (this.el.hidden = true) } }, "Fermer")),
      this.alarm,
      h("h2", {}, "Inviter un administrateur"),
      h("p", { class: "muted" }, "Pour faire jouer tes potes, pas besoin de compte : ouvre une salle et envoie-leur son lien."),
      h("form", { class: "row", on: { submit: invite } }, name, h("button", { class: "btn", attrs: { type: "submit" } }, "Créer un lien")),
      h("label", { class: "door-keep" }, ordinary, "Compte ordinaire : un pseudo réservé, sans pouvoir ouvrir de salle"),
      this.link,
      this.invites,
      h("h2", {}, "Comptes"),
      this.accounts,
      h("h2", {}, "Salles"),
      h("div", { class: "field" }, h("div", {}, h("span", { class: "field-label" }, "Laisser les joueurs héberger"), h("p", { class: "muted small" }, "Permet de confier une partie à l'ordinateur d'un joueur, au lieu du serveur. Le choix se fait ensuite dans la salle, partie par partie : « Qui héberge la partie ».")), this.carry),
      this.rooms,
      h("h2", {}, "Journal"),
      this.audit,
    ]);
  }

  toggle(): void {
    this.el.hidden = !this.el.hidden;
    this.link.hidden = true;
    if (!this.el.hidden) this.shell.act({ t: "admin.list" });
  }

  close(): void {
    this.el.hidden = true;
    // Un lien affiché ne doit pas rester dans la page après le départ de l'hôte.
    this.link.replaceChildren();
  }

  private ask(label: string, title: string, body: string, ok: string, action: ActionInput, danger = false): HTMLElement {
    return h("button", { class: danger ? "link danger" : "link", on: { click: () => this.shell.confirm(title, body, ok, () => this.shell.act(action)) } }, label);
  }

  /** Lien à usage unique tout juste créé : montré ici seulement, à copier maintenant. */
  showLink(l: SentLink): void {
    this.linkFor = l.kind === "password" ? l.name : null;
    const url = h("input", { class: "salon-link", attrs: { readonly: true, "aria-label": "Lien à envoyer" } });
    url.value = l.url;
    const copy = h("button", { class: "btn primary" }, "Copier le lien");
    copy.addEventListener("click", () => {
      url.select();
      navigator.clipboard?.writeText(l.url).then(() => (copy.textContent = "Copié"), () => {});
    });
    this.link.hidden = false;
    this.link.replaceChildren(
      h("p", {}, l.kind === "password" ? `Pour que ${l.name} choisisse un nouveau mot de passe :` : `Invitation${l.kind === "admin" ? " d'administrateur" : ""}${l.name === "invité" ? "" : ` pour ${l.name}`} :`),
      h("div", { class: "row" }, url, copy),
      h("p", { class: "muted" }, `Envoie-le en privé. Il sert une seule fois, jusqu'au ${when(l.expiresAt)}, et ne sera plus affiché.`),
    );
    this.link.scrollIntoView({ block: "nearest" });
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
          h("li", {}, h("span", {}, p.name), h("span", { class: "muted" }, [p.host ? "hôte" : "", p.guest ? "invité" : "", p.connected ? "" : "absent"].filter(Boolean).join(", ")), this.ask("Expulser", "Expulser ce joueur ?", `${p.name} sera retiré de ${where}.${p.guest ? " Son navigateur ne pourra plus y revenir ; avec le lien et un autre, si : change aussi le lien." : " Ce compte ne pourra plus y revenir."}`, "Expulser", { t: "admin.kick", code: r.code, player: p.id }, true)),
        ),
      ),
      h(
        "p",
        { class: "admin-actions" },
        playing ? h("button", { class: "link", on: { click: () => (this.close(), this.shell.act({ t: "room.watch", code: r.code })) } }, "Observer") : null,
        playing ? this.ask(r.paused ? "Reprendre" : "Mettre en pause", r.paused ? "Reprendre la partie ?" : "Mettre en pause ?", `Salle ${where}.`, r.paused ? "Reprendre" : "Mettre en pause", { t: "admin.pause", code: r.code, paused: !r.paused }) : null,
        this.ask("Nouveau lien", "Changer le lien ?", "L'ancien lien d'invitation de cette salle ne marchera plus.", "Changer", { t: "admin.relink", code: r.code }),
        playing ? this.ask("Arrêter la partie", "Arrêter la partie ?", `La partie de ${where} est perdue ; les joueurs reviennent dans la salle.`, "Arrêter", { t: "admin.end", code: r.code }, true) : null,
        this.ask("Supprimer", "Supprimer la salle ?", `${where} disparaît, ses joueurs reviennent à l'accueil.`, "Supprimer", { t: "admin.delete", code: r.code }, true),
      ),
    );
  }

  private account(a: AdminView["accounts"][number]): HTMLElement {
    const state = a.disabled ? "désactivé" : a.online ? "en ligne" : a.seenAt ? `vu le ${when(a.seenAt)}` : "déconnecté";
    const erase = a.erasable
      ? this.ask("Supprimer", `Supprimer le compte de ${a.name} ?`, `C'est définitif. ${a.name} est déconnecté tout de suite et son nom disparaît du site : compte, mot de passe, messages, journal.${a.admin ? " Ses salles passent à un autre administrateur présent dedans, ou se ferment." : ""} Pour revenir, il faudra une nouvelle invitation.`, "Supprimer définitivement", { t: "admin.erase", account: a.id }, true)
      : null;
    const actions = a.admin
      ? [h("span", { class: "muted" }, "administration"), erase]
      : a.disabled
        ? [this.ask("Réactiver", "Réactiver ce compte ?", `${a.name} pourra de nouveau se connecter, avec le même mot de passe.`, "Réactiver", { t: "admin.disable", account: a.id, disabled: false }), erase]
        : [
            h("button", { class: "link", attrs: { title: "Lien à usage unique ; l'ancien mot de passe marche jusque-là." }, on: { click: () => this.shell.act({ t: "admin.reset", account: a.id }) } }, "Mot de passe"),
            a.sessions ? this.ask("Déconnecter", "Déconnecter partout ?", `${a.name} devra retaper son mot de passe sur chaque appareil. Sa place en partie est gardée.`, "Déconnecter", { t: "admin.logout", account: a.id }) : null,
            this.ask("Désactiver", "Désactiver ce compte ?", `${a.name} est déconnecté tout de suite, quitte sa partie et ne peut plus entrer. Tu pourras le réactiver.`, "Désactiver", { t: "admin.disable", account: a.id, disabled: true }, true),
            erase,
          ];
    return h("li", { class: a.disabled ? "off" : "" }, h("span", {}, a.name), h("span", { class: a.online ? "ok" : "muted" }, state), h("span", { class: "admin-actions" }, ...actions));
  }

  render(data: AdminView): void {
    if (this.el.hidden) return;
    // Compte supprimé ou désactivé : le lien de mot de passe affiché ne vaut plus rien.
    if (this.linkFor !== null && !data.accounts.some((a) => a.name === this.linkFor && !a.disabled)) (this.link.hidden = true), this.link.replaceChildren(), (this.linkFor = null);
    this.carry.setAttribute("aria-checked", String(data.site.carry));
    this.alarm.hidden = data.unsaved.length === 0;
    this.alarm.textContent = !data.unsaved.length ? "" : `Le serveur n'arrive plus à enregistrer (${data.unsaved.join(", ")}). Les parties continuent, mais un redémarrage les ferait revenir en arrière. Son disque est sans doute plein.`;
    this.invites.replaceChildren(
      ...data.invites.map((i) =>
        h("li", {}, h("span", {}, i.label), h("span", { class: "muted" }, `${i.kind === "password" ? "mot de passe" : i.kind === "admin" ? "administrateur" : "compte ordinaire"}, ${i.expiresAt ? `jusqu'au ${when(i.expiresAt)}` : "d'avant les comptes"}`), this.ask("Annuler", "Annuler ce lien ?", `Le lien de « ${i.label} » ne marchera plus.`, "Annuler le lien", { t: "admin.revoke", invite: i.id }, true)),
      ),
    );
    this.accounts.replaceChildren(...data.accounts.map((a) => this.account(a)));
    this.rooms.replaceChildren(data.rooms.length ? h("ul", { class: "admin-rooms" }, ...data.rooms.map((r) => this.room(r))) : h("p", { class: "muted" }, "Aucune salle ouverte."));
    this.audit.replaceChildren(
      ...(data.audit.length
        ? data.audit.map((e) => h("li", { class: e.ok ? "" : "ko" }, h("time", {}, when(e.at)), h("span", {}, [ACTIONS[e.action] ?? e.action, e.target, e.ok ? "" : "refusé"].filter(Boolean).join(", ")), h("span", { class: "muted" }, e.admin.split(" (")[0]!)))
        : [h("li", { class: "muted" }, "Rien pour l'instant.")]),
    );
  }
}
