import { appendFileSync, chmodSync, existsSync, readFileSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";

export interface AuditEntry {
  at: string;
  admin: string;
  action: string;
  target: string;
  ok: boolean;
}

const MAX_LOG_BYTES = 2 * 1024 * 1024;

/** Journal des actions d'administration : data/audit.log (une ligne JSON par action, 0600). */
export class AuditLog {
  private readonly file: string;
  private recent: AuditEntry[] = [];

  constructor(dataDir: string) {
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
      // Au-delà de 2 Mo, l'ancien journal est mis de côté (une génération).
      if (statSync(this.file).size > MAX_LOG_BYTES) renameSync(this.file, `${this.file}.1`);
    }
  }

  add(e: Omit<AuditEntry, "at">): AuditEntry {
    const entry = { at: new Date().toISOString(), ...e };
    appendFileSync(this.file, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
    chmodSync(this.file, 0o600);
    this.recent.push(entry);
    if (this.recent.length > 200) this.recent.shift();
    return entry;
  }

  last(n = 50): AuditEntry[] {
    return this.recent.slice(-n).reverse();
  }
}
