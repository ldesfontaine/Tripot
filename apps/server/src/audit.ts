import { appendFileSync, chmodSync, existsSync, readFileSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { scrubFile, scrubJson, type Scrub } from "./scrub.js";

export interface AuditEntry {
  at: string;
  admin: string;
  action: string;
  target: string;
  ok: boolean;
}

const MAX_LOG_BYTES = 2 * 1024 * 1024;

/**
 * Journal des actions d'administration : data/audit.log (une ligne JSON par action, 0600), deux fichiers de
 * 2 Mo au plus. Une ligne que le disque refuse reste visible à l'écran jusqu'au redémarrage.
 */
export class AuditLog {
  private readonly file: string;
  private recent: AuditEntry[] = [];
  private size = 0;

  constructor(
    dataDir: string,
    private readonly written: (failure: unknown) => void = () => {},
  ) {
    this.file = join(dataDir, "audit.log");
    if (existsSync(this.file)) {
      this.recent = readFileSync(this.file, "utf8")
        .split("\n")
        .filter(Boolean)
        .slice(-200)
        .flatMap((l) => {
          try {
            return [JSON.parse(l) as AuditEntry];
          } catch {
            return [];
          }
        });
      this.size = statSync(this.file).size;
    }
  }

  add(e: Omit<AuditEntry, "at">): AuditEntry {
    const entry = { at: new Date().toISOString(), ...e };
    try {
      const line = `${JSON.stringify(entry)}\n`;
      // Au-delà de 2 Mo, l'ancien journal est mis de côté (une génération).
      if (this.size > MAX_LOG_BYTES) {
        renameSync(this.file, `${this.file}.1`);
        this.size = 0;
      }
      appendFileSync(this.file, line, { mode: 0o600 });
      chmodSync(this.file, 0o600);
      this.size += Buffer.byteLength(line);
      this.written(null);
    } catch (e) {
      this.written(e);
    }
    this.recent.push(entry);
    if (this.recent.length > 200) this.recent.shift();
    return entry;
  }

  /** Compte supprimé : le journal garde ce qui s'est passé, plus son nom. */
  forget(scrub: Scrub): void {
    this.recent = this.recent.map((e) => ({ ...e, admin: scrub(e.admin), target: scrub(e.target) }));
    for (const file of [this.file, `${this.file}.1`]) if (existsSync(file)) scrubFile(file, (t) => t.split("\n").map((l) => (l && scrub(l) !== l ? scrubJson(l, scrub) : l)).join("\n"));
    if (existsSync(this.file)) this.size = statSync(this.file).size;
  }

  last(n = 50): AuditEntry[] {
    return this.recent.slice(-n).reverse();
  }
}
