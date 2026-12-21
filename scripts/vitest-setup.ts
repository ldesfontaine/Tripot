import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Toute écriture de données pendant les tests va dans un dossier temporaire.
process.env.TRIPOT_DATA_DIR ??= mkdtempSync(join(tmpdir(), "tripot-test-"));
