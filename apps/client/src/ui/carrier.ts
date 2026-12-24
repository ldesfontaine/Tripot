import type { CarryView, RoomView } from "@tripot/shared";
import type { ClientState, GameClient } from "../net/client.js";
import { Direct, canCarry } from "../net/direct/index.js";
import { h } from "./dom.js";
import { nameIn } from "./hosting.js";
import type { Shell } from "./screen.js";

/*
 * Partie hébergée par un joueur : la demande faite à chacun, et la marque du résultat. Ce module n'est chargé que si le site le permet ; il amène
 * avec lui les liaisons directes. Le choix de l'hôte est dans hosting.ts.
 */

export class CarrierPart {
  private readonly card = h("aside", { class: "claims carrier-ask", attrs: { "aria-live": "polite", "aria-label": "Demande de liaison directe" } });
  private readonly seal = h("p", { class: "carrier-seal", attrs: { hidden: true } });
  readonly els = [this.card, this.seal];
  private direct: Direct | null = null;
  private client: GameClient | null = null;
  private drawn = { card: "", told: "" };

  constructor(
    private readonly shell: Shell,
    private readonly current: () => GameClient | null,
  ) {}

  update(s: ClientState | null): void {
    const room = s?.room ?? null;
    const c = room?.carry ?? null;
    const client = this.current();
    if (client !== this.client) this.direct?.destroy(), (this.direct = null), (this.client = client);
    // Rien à relier tant que personne ne l'a demandé.
    if (client && !this.direct && c?.asked) this.direct = new Direct(client, () => this.shell.state() && this.update(this.shell.state()));
    this.direct?.update();
    if (import.meta.env.DEV || new URLSearchParams(location.search).has("debug")) Object.assign(window, { __porteur: () => this.direct?.debug ?? null });
    this.drawCard(s, room, c);
    this.drawSeal(s, c);
    this.tell(room, c);
  }

  // --- Chacun répond ---------------------------------------------------------------------------------------------

  private drawCard(s: ClientState | null, room: RoomView | null, c: CarryView | null): void {
    const me = s?.playerId ?? "";
    const pending = s?.pending.some((p) => p.action.t === "room.link") ?? false;
    const ask = !!room && !!c?.asked && (c.agreed[me] === undefined || (c.trying?.who === me && c.agreed[me] === 1)) && room.players.some((p) => p.id === me) && !pending;
    const who = c?.trying?.who ?? c?.by ?? "";
    const key = ask ? `${who}:${room.game}` : "";
    if (key === this.drawn.card) return;
    this.drawn.card = key;
    if (!ask) return this.card.replaceChildren();
    const answer = (link: boolean, carry: boolean) => () => {
      // Un navigateur trop ancien joue très bien, mais ne sait pas porter.
      const able = carry && canCarry();
      if (carry && !able && who === me) this.shell.toast("Ce navigateur est trop ancien pour héberger une partie. Mets-le à jour.");
      this.shell.act({ t: "room.link", link, carry: able });
    };
    const ip = "Vos ordinateurs se relient directement : les joueurs de cette partie pourront voir ton adresse IP, et toi la leur.";
    const btn = (label: string, main: boolean, run: () => void) => h("button", { class: main ? "btn primary" : "btn", on: { click: run } }, label);
    const mine = who === me;
    this.card.replaceChildren(
      h(
        "div",
        { class: "claim" },
        h("strong", {}, mine ? "Veux-tu héberger la partie ?" : who ? `${nameIn(room, who)} hébergerait la partie` : "Se relier directement ?"),
        mine ? h("p", {}, "Ton ordinateur fera tourner le jeu pour tout le monde. Il faut le garder allumé, Tripot ouvert, jusqu'à la fin ; tu peux passer sur un autre onglet.") : null,
        h("p", {}, ip),
        mine
          ? h("div", { class: "row end" }, btn("Non", false, answer(false, false)), btn("J'héberge", true, answer(true, true)))
          : h("div", { class: "carrier-answers" }, btn(who ? "D'accord, et je peux prendre la suite" : "D'accord, et je peux héberger", true, answer(true, true)), btn("D'accord, seulement jouer", false, answer(true, false)), btn("Non, rester sur le serveur", false, answer(false, false))),
        mine || !who ? null : h("p", { class: "small" }, `Prendre la suite : si ${nameIn(room, who)} est coupé, ton ordinateur continue la partie.`),
      ),
    );
  }

  // --- Ce qu'on en dit -----------------------------------------------------------------------------------------------

  /** Le résultat d'une partie passée par un joueur est marqué, sur l'écran de fin. */
  private drawSeal(s: ClientState | null, c: CarryView | null): void {
    const over = !!c?.hands.length && !!(s?.game?.view as { ended?: unknown } | undefined)?.ended && s?.room?.phase === "playing";
    this.seal.hidden = !over;
    if (over) this.seal.textContent = `Partie hébergée par ${[...new Set(c.hands)].join(", puis ")}. Résultat non vérifié par le serveur.`;
  }

  /** Un passage de main se dit une fois, à tout le monde. */
  private tell(room: RoomView | null, c: CarryView | null): void {
    const key = c ? `${room?.code}:${c.note}` : "";
    if (key === this.drawn.told) return;
    this.drawn.told = key;
    if (!c?.note || !room) return;
    const me = this.shell.me()?.id ?? "";
    const mine = nameIn(room, me);
    // À qui prend la main, on parle de son ordinateur ; à qui revient, de lui.
    if (c.by === me && me) return void this.shell.toast("C'est ton ordinateur qui fait tourner la partie maintenant. Garde Tripot ouvert.", 8000);
    this.shell.toast(c.note.startsWith(`${mine} est coupé.`) ? c.note.replace(`${mine} est coupé.`, "Tu as été coupé.") : c.note);
  }
}
