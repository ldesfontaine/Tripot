import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LobbySnapshot } from "./lobby.js";

/*
 * Sauvegarde des salons et parties en cours dans data/state.json (0600), écrite de façon
 * atomique (fichier temporaire + rename). Seuls des hachés de jetons de reprise y figurent.
 */
export class StateFile {
  readonly path: string;

  constructor(dataDir: string) {
    this.path = join(dataDir, "state.json");
  }

  load(): LobbySnapshot | null {
    if (!existsSync(this.path)) return null;
    try {
      const data = JSON.parse(readFileSync(this.path, "utf8")) as LobbySnapshot;
      return data.v === 1 ? data : null;
    } catch {
      return null;
    }
  }

  save(snap: LobbySnapshot): void {
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(snap), { mode: 0o600 });
    renameSync(tmp, this.path);
    chmodSync(this.path, 0o600);
  }
}
