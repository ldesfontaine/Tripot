import { MonoFlop, TILES, tradeRefusal, type MPlayer, type MView, type Offer, type Trade } from "@tripot/shared";
import { h } from "../../ui/dom.js";

/* Échanges : fenêtre de composition et offres reçues, toujours lues du côté du joueur. */

const { money, offerText } = MonoFlop;

function side(v: MView, p: MPlayer, label: string): { el: HTMLElement; read: () => Offer } {
  const picked = new Set<number>();
  const number = (max: number, step: number) => h("input", { attrs: { type: "number", min: 0, max, step, value: 0, "aria-label": label } });
  const cash = number(p.cash, 50);
  const exits = number(p.vouchers.exit, 1);
  const list = h("div", { class: "trade-tiles" });
  v.tiles.forEach((o, i) => {
    if (o.owner !== p.id) return;
    const b = h("button", { class: "chip-btn", attrs: { disabled: o.level > 0, title: o.level > 0 ? "Vends d'abord le bâtiment" : "" } }, `${TILES[i]!.name}${o.pledged ? " (en gage)" : ""}`);
    b.addEventListener("click", () => {
      if (!picked.delete(i)) picked.add(i);
      b.classList.toggle("on", picked.has(i));
    });
    list.append(b);
  });
  const built = list.querySelector("button:disabled") !== null;
  if (!list.childElementCount) list.append(h("p", { class: "muted small" }, "Aucun bien."));
  const int = (i: HTMLInputElement, max: number) => Math.min(max, Math.max(0, Math.floor(Number(i.value) || 0)));
  return {
    el: h(
      "div",
      { class: "trade-side" },
      h("h3", {}, label),
      list,
      built ? h("p", { class: "muted small" }, "Les terrains bâtis ne s'échangent qu'une fois leur bâtiment vendu.") : null,
      h("label", { class: "field" }, h("span", { class: "field-label" }, `Argent (max ${money(p.cash)})`), cash),
      p.vouchers.exit ? h("label", { class: "field" }, h("span", { class: "field-label" }, "Bons de sortie"), exits) : null,
    ),
    read: () => ({ cash: int(cash, p.cash), tiles: [...picked], exits: int(exits, p.vouchers.exit) }),
  };
}

export function tradeForm(v: MView, me: MPlayer, other: MPlayer, send: (give: Offer, get: Offer) => void, close: () => void): HTMLElement[] {
  const give = side(v, me, "Tu donnes");
  const get = side(v, other, "Tu reçois");
  return [
    h("h2", {}, `Échange avec ${other.name}`),
    h("div", { class: "trade-grid" }, give.el, get.el),
    h("div", { class: "row end" }, h("button", { class: "btn ghost", on: { click: close } }, "Annuler"), h("button", { class: "btn primary", on: { click: () => send(give.read(), get.read()) } }, "Proposer")),
  ];
}

export function tradeCard(v: MView, t: Trade, me: string, act: (k: "accept" | "reject" | "cancel") => void): HTMLElement {
  const incoming = t.to === me;
  const who = MonoFlop.nameOf(v, incoming ? t.from : t.to);
  const btn = (label: string, k: "accept" | "reject" | "cancel", cls = "", off = false) => h("button", { class: `btn small ${cls}`, attrs: { disabled: off }, on: { click: () => act(k) } }, label);
  const blocked = tradeRefusal(v, t);
  return h(
    "div",
    { class: "offer" },
    h("p", { class: "offer-who" }, incoming ? `${who} te propose un échange` : `Ton offre à ${who}`),
    h("p", {}, h("span", { class: "muted" }, "Tu donnes "), offerText(incoming ? t.get : t.give, t.pledged)),
    h("p", {}, h("span", { class: "muted" }, "Tu reçois "), offerText(incoming ? t.give : t.get, t.pledged)),
    blocked ? h("p", { class: "muted small" }, blocked) : null,
    t.pledged?.length ? h("p", { class: "muted small" }, "Un bien en gage ne rapporte rien tant que son nouveau propriétaire ne l'a pas récupéré à la banque (75 % du prix).") : null,
    h("div", { class: "row" }, ...(incoming ? [btn("Accepter", "accept", "primary", !!blocked), btn("Refuser", "reject")] : [btn("Annuler l'offre", "cancel")])),
  );
}
