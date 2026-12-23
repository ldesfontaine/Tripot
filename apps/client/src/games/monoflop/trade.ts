import { MonoFlop, REGIONS, TILES, offerRefusal, regionBuilt, regionTiles, tradeFee, tradeRefusal, type MPlayer, type MView, type Offer, type Trade } from "@tripot/shared";
import { dot, h } from "../../ui/dom.js";

/*
 * Échanges : fenêtre de composition et offres reçues, toujours lues du côté du joueur. C'est par eux qu'on
 * réunit une région : la fenêtre montre ce qui la complète, pour l'un comme pour l'autre.
 */

const { money, offerText } = MonoFlop;

/** Ce terrain est-il le dernier qui manque à ce joueur pour réunir sa région ? */
const completes = (v: MView, i: number, pid: string): boolean => {
  const { region } = TILES[i]!;
  return region !== undefined && v.tiles[i]!.owner !== pid && regionTiles(region).every((r) => r === i || v.tiles[r]!.owner === pid);
};

function side(v: MView, p: MPlayer, to: MPlayer, label: string, me: MPlayer, wanted: number | undefined, changed: () => void): { el: HTMLElement; read: () => Offer; refresh: (v: MView) => void } {
  const chips = new Map<number, HTMLButtonElement>();
  const most = h("span", { class: "field-label" }, `Argent (max ${money(p.cash)})`);
  let purse = p.cash;
  const picked = new Set<number>();
  const number = (max: number, step: number) => h("input", { attrs: { type: "number", min: 0, max, step, value: 0, "aria-label": label }, on: { input: changed } });
  const cash = number(p.cash, 50);
  const exits = number(p.vouchers.exit, 1);
  const list = h("div", { class: "trade-tiles" });
  const mine = v.tiles.flatMap((o, i) => (o.owner === p.id ? [i] : [])).sort((a, b) => (TILES[a]!.region ?? 99) - (TILES[b]!.region ?? 99) || a - b);
  for (const i of mine) {
    const built = regionBuilt(v, i);
    const { region } = TILES[i]!;
    const last = completes(v, i, to.id);
    const b = h(
      "button",
      { class: `chip-btn${last ? " last" : ""}`, attrs: { disabled: built, title: built ? "Vends d'abord les bâtiments de la région" : `Prix ${money(TILES[i]!.price!)}` } },
      region === undefined ? null : dot(REGIONS[region]!.color),
      `${TILES[i]!.name}${v.tiles[i]!.pledged ? " (en gage)" : ""}`,
      last ? h("span", { class: "chip-note" }, to === me ? "complète ta région" : "complète la sienne") : null,
    );
    const toggle = () => {
      if (!picked.delete(i)) picked.add(i);
      b.classList.toggle("on", picked.has(i));
      changed();
    };
    b.addEventListener("click", toggle);
    if (i === wanted && !built) toggle();
    chips.set(i, b);
    list.append(b);
  }
  const built = list.querySelector("button:disabled") !== null;
  if (!list.childElementCount) list.append(h("p", { class: "muted small" }, "Aucun bien."));
  const int = (i: HTMLInputElement, max: number) => Math.min(max, Math.max(0, Math.floor(Number(i.value) || 0)));
  return {
    el: h(
      "div",
      { class: "trade-side" },
      h("h3", {}, label),
      list,
      built ? h("p", { class: "muted small" }, "Une région bâtie ne s'échange qu'une fois ses bâtiments vendus.") : null,
      h("label", { class: "field" }, most, cash),
      p.vouchers.exit ? h("label", { class: "field" }, h("span", { class: "field-label" }, "Bons de sortie"), exits) : null,
    ),
    // Les autres jouent pendant qu'on compose : l'argent et les terrains suivent.
    refresh: (now) => {
      purse = now.players.find((x) => x.id === p.id)?.cash ?? 0;
      cash.max = String(purse);
      most.textContent = `Argent (max ${money(purse)})`;
      for (const [i, b] of chips) {
        const gone = now.tiles[i]!.owner !== p.id || regionBuilt(now, i);
        b.disabled = gone;
        if (gone && picked.delete(i)) b.classList.remove("on");
      }
    },
    read: () => ({ cash: int(cash, purse), tiles: [...picked], exits: int(exits, p.vouchers.exit) }),
  };
}

/** `wanted` : terrain de l'autre joueur, déjà coché à l'ouverture. */
export function tradeForm(v: MView, me: MPlayer, other: MPlayer, wanted: number | undefined, send: (give: Offer, get: Offer) => void, close: () => void): { content: HTMLElement[]; refresh: (v: MView) => void } {
  const sum = h("p", { class: "muted small" });
  const go = h("button", { class: "btn primary", on: { click: () => send(give.read(), get.read()) } }, "Proposer");
  const worth = (o: Offer) => o.cash + o.tiles.reduce((a, i) => a + TILES[i]!.price!, 0);
  let ready = false;
  let now = v;
  const update = () => {
    if (!ready) return;
    const [a, b] = [give.read(), get.read()];
    // Rien de coché : ce qu'il faut faire. Un seul côté : pourquoi ça ne part pas.
    const blank = (o: Offer) => !o.cash && !o.tiles.length && !o.exits;
    const no = blank(a) && blank(b) ? "Choisis ce que chacun apporte : un échange a toujours une contrepartie." : offerRefusal(a, b);
    const fee = tradeFee(now, b.tiles);
    sum.textContent = no ?? `Au prix du plateau, tu donnes ${money(worth(a))} et tu reçois ${money(worth(b))}.${fee ? ` En plus, ${money(fee)} à la banque pour les biens reçus en gage.` : ""}`;
    go.disabled = !!no;
  };
  const give = side(v, me, other, "Tu donnes", me, undefined, update);
  const get = side(v, other, me, "Tu reçois", me, wanted, update);
  ready = true;
  update();
  const content = [
    h("h2", {}, `Échange avec ${other.name}`),
    h("div", { class: "trade-grid" }, give.el, get.el),
    sum,
    h("div", { class: "row end" }, h("button", { class: "btn ghost", on: { click: close } }, "Annuler"), go),
  ];
  return {
    content,
    refresh(next) {
      now = next;
      give.refresh(next);
      get.refresh(next);
      update();
    },
  };
}

export function tradeCard(v: MView, t: Trade, me: string, act: (k: "accept" | "reject" | "cancel") => void): HTMLElement {
  const incoming = t.to === me;
  const who = MonoFlop.nameOf(v, incoming ? t.from : t.to);
  const btn = (label: string, k: "accept" | "reject" | "cancel", cls = "", off = false) => h("button", { class: `btn small ${cls}`, attrs: { disabled: off }, on: { click: () => act(k) } }, label);
  const blocked = tradeRefusal(v, t);
  const fee = tradeFee(v, (incoming ? t.give : t.get).tiles);
  return h(
    "div",
    { class: "offer" },
    h("p", { class: "offer-who" }, incoming ? `${who} te propose un échange` : `Ton offre à ${who}`),
    h("p", {}, h("span", { class: "muted" }, "Tu donnes "), offerText(incoming ? t.get : t.give, t.pledged)),
    h("p", {}, h("span", { class: "muted" }, "Tu reçois "), offerText(incoming ? t.give : t.get, t.pledged)),
    blocked ? h("p", { class: "muted small" }, blocked) : null,
    t.pledged?.length ? h("p", { class: "muted small" }, `Un bien en gage ne rapporte rien tant qu'on ne l'a pas récupéré.${fee ? ` Le recevoir te coûte ${money(fee)} à la banque.` : ""}`) : null,
    h("div", { class: "row" }, ...(incoming ? [btn("Accepter", "accept", "accept", !!blocked), btn("Refuser", "reject")] : [btn("Annuler l'offre", "cancel")])),
  );
}
