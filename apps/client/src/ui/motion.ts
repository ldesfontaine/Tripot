/*
 * Entrées et sorties des panneaux. Une sortie se joue sur une copie, déjà hors d'atteinte : l'interface
 * réelle change tout de suite, rien n'attend la fin d'une animation.
 */
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const FAST = location.search.includes("fast");
const still = (): boolean => FAST || document.hidden || reduced.matches;

export type Way = "right" | "left" | "up" | "fade" | "pop" | "card";

const AWAY: Record<Way, Keyframe> = {
  right: { opacity: 0, transform: "translateX(26px)" },
  left: { opacity: 0, transform: "translateX(-26px)" },
  up: { opacity: 0, transform: "translateY(14px)" },
  fade: { opacity: 0 },
  pop: { opacity: 0, transform: "scale(0.96) translateY(10px)" },
  card: { opacity: 0, transform: "translateY(46px) rotate(-2.5deg) scale(0.94)" },
};
/** Arrivée longue avec un soupçon d'élan ; départ franc. */
const IN = "cubic-bezier(0.22, 1.12, 0.36, 1)";
const OUT = "cubic-bezier(0.5, 0, 0.85, 0.5)";

export function enter(el: Element, way: Way, ms = 320): void {
  if (still()) return;
  el.animate([AWAY[way], { opacity: 1, transform: "none" }], { duration: ms, easing: way === "fade" ? "ease-out" : IN });
}

/** Fait sortir l'élément tel qu'il est à l'écran ; à appeler juste avant de le vider, de le cacher ou de le retirer. */
export function leave(el: HTMLElement, way: Way, ms = 200): void {
  if (still() || !el.isConnected) return;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  ghost.classList.add("ghost");
  Object.assign(ghost.style, { position: "fixed", left: `${r.left}px`, top: `${r.top}px`, right: "auto", bottom: "auto", width: `${r.width}px`, height: `${r.height}px`, margin: "0", translate: "none" });
  el.parentElement!.append(ghost);
  ghost.scrollTop = el.scrollTop;
  void ghost.animate([{ opacity: 1, transform: "none" }, AWAY[way]], { duration: ms, easing: OUT, fill: "forwards" }).finished.finally(() => ghost.remove());
}

/**
 * Remplace le contenu de `parent` par `fresh` sans toucher à ce qui n'a pas changé (un bouton qu'on est en
 * train de cliquer reste le même) : `data-k` dit qui est qui ; le nouveau entre, le disparu sort.
 */
export function reconcile(parent: HTMLElement, fresh: HTMLElement[], way: Way): void {
  const old = new Map([...parent.children].filter((e): e is HTMLElement => e instanceof HTMLElement && !e.classList.contains("ghost")).map((e) => [e.dataset.k ?? "", e]));
  const kept: HTMLElement[] = [];
  const born: HTMLElement[] = [];
  for (const el of fresh) {
    const was = old.get(el.dataset.k ?? "");
    old.delete(el.dataset.k ?? "");
    if (was?.isEqualNode(el)) kept.push(was);
    else {
      if (was) was.replaceWith(el);
      else born.push(el);
      kept.push(el);
    }
  }
  for (const el of old.values()) {
    leave(el, way);
    el.remove();
  }
  kept.forEach((el, k) => {
    if (parent.children[k] !== el) parent.insertBefore(el, parent.children[k] ?? null);
  });
  for (const el of born) enter(el, way);
}

/** Même contenu, nœud pour nœud ? */
export const same = (a: Element, b: Element): boolean => a.childNodes.length === b.childNodes.length && [...a.childNodes].every((n, k) => n.isEqualNode(b.childNodes[k]!));
