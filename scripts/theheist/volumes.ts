#!/usr/bin/env tsx
/*
 * Les volumes d'un lieu, pour l'atelier Blender : ce que les deux zones ont en commun, puis ce que chacune a en plus.
 *   tsx scripts/theheist/volumes.ts metro > volumes.json
 */
import { bacKind, bacTurn, mapDef, type MapId, type Solid } from "../../packages/shared/src/games/theheist/index.ts";

const id = process.argv[2] as MapId;
const r = (v: number): number => Math.round(v * 1e4) / 1e4;
const flat = (s: Solid) => ({ look: s.look, x0: r(s.x - s.hw), y0: r(s.y - s.hd), x1: r(s.x + s.hw), y1: r(s.y + s.hd), z0: r(s.z0), z1: r(s.z1), ...(s.ramp && { ramp: s.ramp }), ...(id === "metro" && s.look === "bac" && bacKind(s) === "banc_plein" && { dos: bacTurn(s) }) });
const [grande, petite] = [false, true].map((small) => new Map(mapDef(id, small).solids.map((s) => [JSON.stringify(flat(s)), flat(s)] as const))) as [Map<string, object>, Map<string, object>];
const only = (a: Map<string, object>, b: Map<string, object>): object[] => [...a].filter(([k]) => !b.has(k)).map(([, s]) => s);
console.log(JSON.stringify({ commun: [...grande].filter(([k]) => petite.has(k)).map(([, s]) => s), grande: only(grande, petite), petite: only(petite, grande) }));
