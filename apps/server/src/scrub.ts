import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { writePrivate } from "./files.js";

/*
 * Effacer quelqu'un d'un texte : son pseudo entier, jamais un morceau de mot (« Al » n'abîme pas « Alice »), et le numéro de son compte.
 */

/** Le nom que prend un compte supprimé, dans une partie en cours comme dans le journal. */
export const GONE = "Compte supprimé";

export type Scrub = (text: string) => string;

export function scrubber(name: string, account: string): Scrub {
  const literal = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const alone = new RegExp(`(?<![\\p{L}\\p{N}])${literal}(?![\\p{L}\\p{N}])`, "gu");
  return (text) => text.replaceAll(account, "supprimé").replace(alone, GONE);
}

/** Les valeurs d'un JSON, jamais ses clés : un pseudo « name » ne casse pas le fichier. Illisible, il se traite comme du texte. */
export function scrubJson(text: string, scrub: Scrub): string {
  try {
    return JSON.stringify(JSON.parse(text, (_, v: unknown) => (typeof v === "string" ? scrub(v) : v)));
  } catch {
    return scrub(text);
  }
}

/** Réécrit un fichier seulement s'il parlait de lui. */
export function scrubFile(path: string, change: (text: string) => string): void {
  const was = readFileSync(path, "utf8");
  const now = change(was);
  if (now !== was) writePrivate(path, now);
}

/** Copies mises de côté (d'avant les comptes, ou illisibles) : plus rien ne les relit, mais elles parlent encore de lui. */
export function scrubCopies(dir: string, scrub: Scrub, aside = false): void {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, f.name);
    if (f.isDirectory()) scrubCopies(path, scrub, true);
    else if (f.isFile() && (aside || /\.illisible-\d+\.json$/.test(f.name))) scrubFile(path, (t) => (scrub(t) === t ? t : scrubJson(t, scrub)));
  }
}
