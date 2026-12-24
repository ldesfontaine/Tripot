#!/usr/bin/env tsx
/*
 * Le plan d'un lieu vu de dessus : murs, couverts, passages, lampes, routes, et les endroits où l'on se fait voir.
 *   tsx scripts/theheist/plan.ts casino petite /tmp/plan.svg [points.jsonl de discretion.ts]
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { loadMap } from "../../packages/shared/src/games/theheist/maps.ts";
import type { MapId } from "../../packages/shared/src/games/theheist/props.ts";

const [id = "casino", size = "petite", out = "/tmp/plan.svg", points = ""] = process.argv.slice(2);
const small = size === "petite";
const { def } = loadMap(id as MapId, small);
const P = id === "metro" ? 1.1 : 0;
const K = 22;
const M = 30;
const X = (x: number) => M + x * K;
const Y = (y: number) => M + (def.d - y) * K;
const el: string[] = [];
const rect = (s: { x: number; y: number; hw: number; hd: number }, fill: string, more = ""): void => void el.push(`<rect x="${X(s.x - s.hw)}" y="${Y(s.y + s.hd)}" width="${s.hw * 2 * K}" height="${s.hd * 2 * K}" fill="${fill}" ${more}/>`);
const text = (x: number, y: number, t: string, fill = "#f2e8da", px = 15): void => void el.push(`<text x="${X(x)}" y="${Y(y)}" fill="${fill}" font-size="${px}" text-anchor="middle" font-family="sans-serif" font-weight="700">${t}</text>`);

for (const l of def.lamps) el.push(`<circle cx="${X(l.x)}" cy="${Y(l.y)}" r="${l.r * 0.62 * K}" fill="#ffd27a" opacity="${l.z < P + 4.8 || id === "rue" ? 0.13 * l.power + 0.03 : 0.04}"/>`);
const solids = [...def.solids].sort((a, b) => a.z1 - b.z1);
for (const s of solids) {
  if (["dalle", "quai"].includes(s.look)) continue;
  const base = s.z0 - P;
  const top = s.z1 - P;
  if (base > 3) {
    if (s.look === "tenture" || s.look === "cloison") rect(s, "#6b7fb0", 'opacity="0.8"');
    continue;
  }
  if (s.ramp) rect(s, "#4a4257", 'stroke="#8d82a0"');
  else if (base >= 0.9) rect(s, "none", 'stroke="#8d82a0" stroke-dasharray="4 4"');
  else if (top >= 1.6) rect(s, s.look === "paravent" || s.look === "ilot" ? "#c9925a" : "#d9cfc4");
  else rect(s, "#7d6e8c");
}
const COLORS = ["#5ec8a5", "#6fb4ff", "#ff8fa3", "#d6a4ff", "#ffe08a", "#9be36b", "#ff9f5a"];
const file = `${out}.json`;
execFileSync(process.execPath, [...process.execArgv, "scripts/theheist/discretion.ts", "routes", `--map=${id}`, `--taille=${size}`, `--json=${file}`]);
const goals = JSON.parse(readFileSync(file, "utf8")) as { goal: string; routes: { x: number; y: number; z: number }[][]; held: { n: number; x: number; y: number } }[];
rmSync(file);
goals[0]!.routes.forEach((r, i) => el.push(`<polyline points="${r.map((p) => `${X(p.x)},${Y(p.y)}`).join(" ")}" fill="none" stroke="${COLORS[i % COLORS.length]}" stroke-width="4" stroke-linejoin="round" opacity="0.9"/>`));
// Ce qui se passe autrement que par une porte : toits reliés, galeries, échelles.
for (const s of def.solids) if (s.look === "planche") rect(s, "#c98a3c", 'stroke="#ffe0a8" stroke-width="2"');
for (const [x0, y0, x1, y1] of def.ducts ?? []) rect({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, hw: (x1 - x0) / 2, hd: (y1 - y0) / 2 }, "#3f8fd6", 'opacity="0.55" stroke="#9fd0ff" stroke-dasharray="6 4"');
for (const g of def.gates) {
  const c = { porte: "#4aa3ff", grille: "#38d39f", volet: "#ffb347", fenetre: "#9fe8ff", trappe: "#b4809c", treuil: "#ffd23f", entree: "#ff8a5c" }[g.kind];
  rect({ x: g.x, y: g.y, hw: g.along === "x" ? g.w / 2 : 0.2, hd: g.along === "x" ? 0.2 : g.w / 2 }, c);
}
if (points && existsSync(points)) for (const l of readFileSync(points, "utf8").split("\n").filter(Boolean)) {
  const p = JSON.parse(l) as { map: string; n: number; x: number; y: number; bag: boolean };
  if (p.map === id && p.n <= 4 === small) el.push(`<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="4.5" fill="${p.bag ? "#ffb347" : "#ff4d5e"}" opacity="0.6"/>`);
}
for (const l of def.ladders) el.push(`<path d="M${X(l.x) - 9} ${Y(l.y) - 9}v18M${X(l.x) + 9} ${Y(l.y) - 9}v18M${X(l.x) - 9} ${Y(l.y) - 5}h18M${X(l.x) - 9} ${Y(l.y) + 1}h18M${X(l.x) - 9} ${Y(l.y) + 7}h18" stroke="#ffe08a" stroke-width="2.5" fill="none"/>`);
for (const l of def.pool) el.push(`<rect x="${X(l.x) - 6}" y="${Y(l.y) - 6}" width="12" height="12" transform="rotate(45 ${X(l.x)} ${Y(l.y)})" fill="#ffb347" stroke="#241a2c"/>`), text(l.x, l.y + 0.7, l.sign, "#ffd9a0", 13);
if (def.own && def.own.kind !== "phares") el.push(`<circle cx="${X(def.own.x)}" cy="${Y(def.own.y)}" r="13" fill="none" stroke="#fff3c8" stroke-width="4"/>`);
for (const s of def.thieves) el.push(`<circle cx="${X(s.x)}" cy="${Y(s.y)}" r="8" fill="#ff8a5c" stroke="#fff"/>`);
for (const s of def.guards) el.push(`<rect x="${X(s.x) - 7}" y="${Y(s.y) - 7}" width="14" height="14" fill="#5b9bff" stroke="#fff"/>`);
el.push(`<rect x="${X(def.target.x) - 10}" y="${Y(def.target.y) - 10}" width="20" height="20" transform="rotate(45 ${X(def.target.x)} ${Y(def.target.y)})" fill="#ffd23f" stroke="#fff" stroke-width="2"/>`);
for (const e of def.exits) el.push(`<circle cx="${X(e.x)}" cy="${Y(e.y)}" r="${e.r * K}" fill="none" stroke="#38d39f" stroke-width="4"/>`), text(e.x, e.y - e.r - 0.9, "SORTIE", "#38d39f");
const w = def.w * K + M * 2;
const h = def.d * K + M * 2 + 50;
const legend = [["#ff8a5c", "départ voleur"], ["#5b9bff", "départ vigile"], ["#ffd23f", "cible"], ["#38d39f", "grille"], ["#4aa3ff", "porte"], ["#ffb347", "volet"], ["#9fe8ff", "fenêtre"], ["#c9925a", "paravent, îlot"], ["#7d6e8c", "couvert bas"], ["#6b7fb0", "à l'étage"], ["#3f8fd6", "galerie"], ["#ffe08a", "échelle"], ["#c98a3c", "planche"], ["#fff3c8", "lampe à soi (cercle)"], ...(points ? [["#ff4d5e", "vu ici"]] : [])] as [string, string][];
let [lx, row] = [M, 0];
for (const [c, t] of legend) {
  const wide = 34 + t.length * 7.6;
  if (lx + wide > w - M) (lx = M), row++;
  el.push(`<rect x="${lx}" y="${h - 52 + row * 22}" width="14" height="14" fill="${c}"/><text x="${lx + 19}" y="${h - 40 + row * 22}" fill="#f2e8da" font-size="13" font-family="sans-serif">${t}</text>`);
  lx += wide;
}
writeFileSync(out, `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#241a2c"/>${el.join("")}</svg>`);
for (const g of goals) console.log(`${g.goal} : ${g.routes.length} routes, un vigile immobile en tient ${g.held.n}`);
