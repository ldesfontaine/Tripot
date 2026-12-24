import { h } from "../../ui/dom.js";

/*
 * Une carte en carton, recto et verso, en CSS 3D : le navigateur ne compose que la carte qui bouge, rien ne tourne quand
 * elle est posée. Commun aux jeux à titres ou à cartes gardées en main.
 */

export function flipCard(front: HTMLElement, back: HTMLElement, cls = ""): HTMLElement {
  front.classList.add("flip-face", "flip-front");
  back.classList.add("flip-face", "flip-back");
  return h("div", { class: `flip-card ${cls}` }, h("span", { class: "flip-shadow" }), h("div", { class: "flip-body" }, front, back));
}

/** L'ombre sur la table se resserre quand la carte est sur la tranche. */
const SHADOW: Keyframe[] = [{ transform: "scaleX(1)" }, { transform: "scaleX(0.12)" }, { transform: "scaleX(1)" }];

/** Un bouton qui retourne la carte d'un clic ; `down` : posée côté verso (un bien en gage). */
export function turnable(card: HTMLElement, label: string, down = false): HTMLElement {
  const b = h("button", { class: `flip-toggle${down ? " down" : ""}`, attrs: { "aria-label": `Retourner ${label}`, "aria-pressed": down }, on: { click: () => flip() } }, card);
  const flip = () => {
    b.setAttribute("aria-pressed", String(b.classList.toggle("down")));
    card.querySelector(".flip-shadow")?.animate(SHADOW, { duration: 450, easing: "ease-in-out" });
  };
  return b;
}

/**
 * La carte arrive face cachée, se retourne, se laisse lire, puis file dans la main (`to`). Un clic la passe.
 * `pace` divise les durées, comme la vitesse réglée par le joueur.
 */
export function deal(host: HTMLElement, card: HTMLElement, to: () => Element | null, pace = 1): { done: Promise<void>; skip: () => void } {
  const layer = h("div", { class: "deal-layer" }, card);
  host.append(layer);
  const body = card.querySelector<HTMLElement>(".flip-body")!;
  const running: Animation[] = [];
  const play = (el: HTMLElement, frames: Keyframe[], ms: number, delay = 0) => {
    const a = el.animate(frames, { duration: ms / pace, delay: delay / pace, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)", fill: "both" });
    running.push(a);
    return a.finished;
  };
  let skipped = false;
  const skip = () => {
    skipped = true;
    for (const a of running) a.cancel();
    layer.remove();
  };
  layer.addEventListener("click", skip);
  const run = async () => {
    await Promise.all([
      play(card, [{ transform: "translateY(42vh) rotate(-9deg) scale(0.7)", opacity: 0 }, { transform: "none", opacity: 1 }], 520),
      play(body, [{ transform: "rotateY(180deg)" }, { transform: "rotateY(0deg)" }], 620, 420),
      play(card.querySelector<HTMLElement>(".flip-shadow")!, SHADOW, 620, 420),
    ]);
    const at = to()?.getBoundingClientRect();
    const from = card.getBoundingClientRect();
    const dx = at ? at.x + at.width / 2 - (from.x + from.width / 2) : 0;
    const dy = at ? at.y + at.height / 2 - (from.y + from.height / 2) : 0;
    await play(card, [{ transform: "none", opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) rotate(6deg) scale(0.08)`, opacity: 0.6 }], 520, 1500);
  };
  const done = run()
    .catch((e: unknown) => {
      // Une animation annulée (passée d'un clic) rejette sa promesse : ce n'est pas une panne.
      if (!skipped) throw e;
    })
    .finally(() => layer.remove());
  return { done, skip };
}
