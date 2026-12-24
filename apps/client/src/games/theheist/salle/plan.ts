import type { MapDef, Solid } from "@tripot/shared/theheist";
import { fineMatter } from "../matters.js";

/*
 * Ce que les lieux faits d'un seul tenant dans l'atelier (art/blender/salle/, rue/, metro/) remplacent dans le lieu dessiné par le code.
 * `?salle=avant` dans l'adresse ramène l'ancienne sur cet appareil, `?salle=neuve` la nouvelle.
 */
const KEY = "tripot.theheist.salle";
const asked = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("salle");
if (asked === "avant") localStorage.setItem(KEY, asked);
else if (asked === "neuve") localStorage.removeItem(KEY);

/** Le vide de la salle, murs compris, repère des règles. */
const ROOM = { x0: 11.9, y0: 7.9, x1: 34.1, y1: 28.1 } as const;
export const inRoom = (x: number, y: number): boolean => x > ROOM.x0 && x < ROOM.x1 && y > ROOM.y0 && y < ROOM.y1;
/** Le reste du rez-de-chaussée : l'entrée, les ailes et le côté service, faits à part (entree.py, ailes.py, autour.glb). */
const AROUND = { x0: 0.6, y0: 0.6, x1: 45.4, y1: 39.4 } as const;
const inside = (x: number, y: number): boolean => x > AROUND.x0 && x < AROUND.x1 && y > AROUND.y0 && y < AROUND.y1;
/** Le sol que ces modèles apportent, par lieu. */
const GROUNDS: Partial<Record<MapDef["id"], readonly [number, number, number, number]>> = { casino: [AROUND.x0, AROUND.y0, AROUND.x1, AROUND.y1], rue: [0.6, 0.6, 47.4, 33.4], metro: [0.6, 0.6, 55.4, 32.4] };
export const groundOf = (id: MapDef["id"]): readonly [number, number, number, number] | undefined => (newRoom(id) ? GROUNDS[id] : undefined);
const AROUND_LOOKS = new Set(["paravent", "bac", "comptoir", "jardiniere", "rangee", "ilot", "sofa", "tapis", "grille"]);
/** À l'étage, ce que la mezzanine porte ; les murs des bureaux, eux, restent ceux du code. */
const UPSTAIRS = new Set(["cloison", "comptoir", "sofa"]);
const NONE = new Set<string>();
const LOOKS = new Set(["paravent", "ilot", "bac", "jupe", "podium", "colonne", "tenture", "escalier", "tapis", "rail"]);

/** La rue, bâtie d'un coup elle aussi (art/blender/rue/kit.py). Ce qui n'y est pas garde son modèle : conteneurs, échelles, échafaudage. */
const STREET = new Set(["hotel", "facade", "boutique", "dalle", "pilier", "comptoir", "paravent", "palissade", "bac", "jardiniere", "mur", "acrotere", "souche", "cabane", "zinc", "kiosque", "voiture", "fourgon", "pigeonnier", "reservoir"]);
/** Le métro (art/blender/metro/kit.py) : tout, sauf les grilles, les rideaux de fer, les échelles et les vitrines. La rame est à part. */
const STATION = new Set(["mur", "tunnel", "quai", "carrelage", "technique", "dalle", "pilier", "escalier", "rampe", "platelage", "rail", "banquette", "panneau", "bac", "caisson", "cabine", "kiosque", "portique"]);

export const newRoom = (_id: MapDef["id"]): boolean => typeof localStorage !== "undefined" && fineMatter.get() && localStorage.getItem(KEY) !== "avant";
/** Ce volume a-t-il son habillage dans la nouvelle salle ? Dans la rue, pas le panneau suspendu au-dessus d'une vitrine à deux faces : il garde l'ancien dessin. */
export const covered = (s: Solid, id: MapDef["id"] = "casino"): boolean => (id === "metro" ? STATION.has(s.look) : id === "rue" ? STREET.has(s.look) && !(s.look === "paravent" && s.z0 > 1) : inCasino(s));
const inCasino = (s: Solid): boolean => LOOKS.has(s.look) && inRoom(s.x, s.y) || (inside(s.x, s.y) && (s.look === "gaine" || (s.look === "paravent" && s.z0 > 1) || (s.z0 < 0.1 ? AROUND_LOOKS : s.z0 === 3.6 && s.z1 < 6 ? UPSTAIRS : NONE).has(s.look)));

/** Rang libre dans les forces de lampes : les lustres qui ne tombent pas, et les appliques. Ils brûlent tant que la salle a une lampe du secteur allumée. */
export const CROWNS = 47;
/** Lampes dont ils dépendent : celles du secteur, dans la zone de la première. */
export const crownLamps = (def: MapDef): number[] => (def.id === "casino" && newRoom(def.id) ? def.lamps.flatMap((l, i) => (l.mains && l.place === undefined && l.zone === def.lamps[0]!.zone ? [i] : [])) : []);
/** Lustres de la nouvelle salle : x, y, bas, taille. Les mêmes que dans kit.py. Le premier suit la première lampe de la map, et peut tomber avec elle. */
const LUSTRES: readonly (readonly [number, number, number, number])[] = [[23, 14.4, 4.6, 1.5], [23, 21.6, 4.6, 1.5], [17.2, 14.2, 4.4, 1], [29.2, 20.8, 4.4, 1], [17.2, 21, 4.4, 1], [29.2, 14.8, 4.4, 1]];
export const crowns = (id: MapDef["id"]): typeof LUSTRES => (id === "casino" && newRoom(id) ? LUSTRES : []);
