import type { Solid } from "./space.js";

/*
 * Ce qui s'ouvre, se ferme et se casse. Une porte ne retient personne : la pousser l'ouvre, sans bruit en marchant, avec
 * fracas en courant ; fermée, elle cache. Une grille se dégage à la main et ne laisse passer que des voleurs. Un volet
 * ou une fenêtre s'ouvre doucement, ou vole en éclats si l'on saute au travers. Tout laisse une trace, et c'est ce que lisent les vigiles.
 */

export const Gate = { Shut: 0, Open: 1, Broken: 2, Locked: 3 } as const;
export type GateKind = "porte" | "grille" | "volet" | "fenetre";
export interface GateDef {
  kind: GateKind;
  x: number;
  y: number;
  /** Bas et haut du passage. */
  z0: number;
  z1: number;
  /** Largeur du passage, et axe du mur : "x" s'il court d'ouest en est. */
  w: number;
  along: "x" | "y";
}
/** Épaisseur du mur, et de ce qui le ferme. */
const WALL = 0.3;
const LEAF = 0.08;

export interface GateBox {
  hw: number;
  hd: number;
}
export const boxOf = (g: GateDef, thick = WALL): GateBox => (g.along === "x" ? { hw: g.w / 2, hd: thick / 2 } : { hw: thick / 2, hd: g.w / 2 });

const leaves = new WeakMap<GateDef, Solid>();
/** Ce que voit le regard : un passage fermé est opaque. Les corps, eux, suivent `blocks`. */
export function leafOf(g: GateDef): Solid {
  let s = leaves.get(g);
  if (!s) leaves.set(g, (s = { x: g.x, y: g.y, ...boxOf(g, LEAF), z0: g.z0, z1: g.z1, look: g.kind, soft: true, ...(g.kind === "fenetre" ? { clear: true } : {}) }));
  return s;
}
export const shutOf = (st: number): boolean => st === Gate.Shut || st === Gate.Locked;

/** Ce passage arrête-t-il ce corps ? `dash` : lancé, en l'air ; `thief` : les vigiles ne rampent pas. */
export function blocks(g: GateDef, st: number, thief: boolean, dash: boolean): boolean {
  if (g.kind === "porte") return st === Gate.Locked;
  if (g.kind === "grille") return !thief || st === Gate.Shut;
  return st === Gate.Shut && !dash;
}

/** Geste possible à la main, selon le camp : état obtenu, et durée en ticks. */
export function handle(g: GateDef, st: number, thief: boolean): { to: number; ticks: number; name: string } | null {
  if (g.kind === "porte") {
    if (st === Gate.Open || st === Gate.Broken) return { to: Gate.Shut, ticks: 8, name: "fermer la porte" };
    if (st === Gate.Shut) return thief ? null : { to: Gate.Locked, ticks: 60, name: "verrouiller la porte" };
    return thief ? { to: Gate.Open, ticks: 150, name: "forcer la porte" } : { to: Gate.Shut, ticks: 30, name: "déverrouiller la porte" };
  }
  if (g.kind === "grille") return st === Gate.Shut ? (thief ? { to: Gate.Open, ticks: 40, name: "dégager la grille" } : null) : thief ? null : { to: Gate.Shut, ticks: 60, name: "remettre la grille" };
  return st === Gate.Shut && thief ? { to: Gate.Open, ticks: 50, name: g.kind === "fenetre" ? "ouvrir la fenêtre" : "ouvrir le volet" } : null;
}
