#!/usr/bin/env tsx
/* Combien de balles et de secondes pour mettre à terre, par classe, de face et de dos : tsx scripts/theheist/duels.ts [--distances=2,5,8,12] */
import { CLASSES, toFell } from "../../packages/shared/src/games/theheist/classes.ts";
import { RYTHME } from "../../packages/shared/src/games/theheist/rythme.ts";

const at = (process.argv.find((a) => a.startsWith("--distances="))?.split("=")[1] ?? "2,5,8,12").split(",").map(Number);
const cell = ({ hits, sec }: { hits: number; sec: number }, club: boolean): string => (hits === Infinity ? "hors de portée" : club ? "1 coup" : `${hits} en ${sec.toFixed(1).replace(".", ",")} s`);
console.log(`| Qui tire | Sur qui | ${at.map((d) => `De face, ${d} m | De dos, ${d} m`).join(" | ")} |\n|---|---|${at.map(() => "---:|---:|").join("")}`);
for (const by of CLASSES) for (const on of CLASSES) if (by.team !== on.team)
  console.log(`| ${by.name} | ${on.name} (${on.hp}) | ${at.map((d) => `${cell(toFell(by.weapon, on.hp, d), false)} | ${cell(toFell(by.weapon, on.hp, d, RYTHME.dos), !!by.club && d <= by.club.range)}`).join(" | ")} |`);
