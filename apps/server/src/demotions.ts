import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { withLock, writePrivate } from "./files.js";

/*
 * Retraits du rôle d'administrateur demandés en console (`pnpm invite demote`). Seul le serveur écrit les
 * comptes : la commande laisse sa demande dans data/demotions.json, que le serveur applique aussitôt, ou à son
 * prochain démarrage.
 */

const FileSchema = z.object({ demotions: z.array(z.string()) });

const fileOf = (dataDir: string): string => join(dataDir, "demotions.json");

/** Comptes dont le rôle attend d'être retiré. */
export function pendingDemotions(dataDir: string): string[] {
  const file = fileOf(dataDir);
  return existsSync(file) ? FileSchema.parse(JSON.parse(readFileSync(file, "utf8"))).demotions : [];
}

function edit(dataDir: string, change: (ids: string[]) => string[]): void {
  const file = fileOf(dataDir);
  withLock(file, () => writePrivate(file, JSON.stringify({ demotions: change(pendingDemotions(dataDir)) })));
}

export const orderDemotion = (dataDir: string, account: string): void => edit(dataDir, (ids) => [...new Set([...ids, account])]);
export const clearDemotion = (dataDir: string, account: string): void => edit(dataDir, (ids) => ids.filter((id) => id !== account));
