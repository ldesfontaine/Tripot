import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { writePrivate } from "./files.js";

/** Réglages de tout le site, choisis dans l'administration : data/site.json. Absents ou illisibles : tout est éteint. */
const SiteSchema = z.object({
  /** Un joueur peut porter une partie à la place du serveur. */
  carry: z.boolean().default(false),
});
type Site = z.infer<typeof SiteSchema>;

export class SiteStore {
  private readonly file: string;
  private site: Site = SiteSchema.parse({});

  constructor(dataDir: string) {
    this.file = join(dataDir, "site.json");
    if (!existsSync(this.file)) return;
    try {
      this.site = SiteSchema.parse(JSON.parse(readFileSync(this.file, "utf8")));
    } catch {
      // Illisible : éteint, le réglage se refait d'un clic.
    }
  }

  get carry(): boolean {
    return this.site.carry;
  }

  /** Le changement vaut tout de suite, même si le disque refuse de l'écrire (l'erreur sort d'ici). */
  set(change: Partial<Site>): void {
    this.site = { ...this.site, ...change };
    writePrivate(this.file, JSON.stringify(this.site));
  }
}
