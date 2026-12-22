import { chmodSync, closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

/*
 * Fichiers de données : lisibles par le seul propriétaire du serveur (0600, dossier 0700) et écrits
 * de façon atomique (fichier temporaire puis renommage) : jamais de fichier à moitié écrit.
 */

/** Le disque refuse d'écrire (plein, en lecture seule, retiré). Le fichier d'avant est intact. */
export class StorageError extends Error {
  constructor(file: string, cause: unknown) {
    super(`écriture impossible, ${basename(file)} : ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  }
}

/** `durable` : attend que le disque ait écrit (comptes, invitations, sessions). */
export function writePrivate(file: string, data: string, durable = true): void {
  const tmp = `${file}.tmp`;
  // Un reste d'écriture interrompue garderait ses anciens droits : on repart d'un fichier neuf.
  rmSync(tmp, { force: true });
  try {
    const fd = openSync(tmp, "wx", 0o600);
    try {
      writeFileSync(fd, data);
      if (durable) fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, file);
  } catch (e) {
    // Disque plein : l'ancien fichier est intact, et le morceau écrit ne doit pas garder la place prise.
    try {
      rmSync(tmp, { force: true });
    } catch {
      // Rien de plus à faire.
    }
    throw new StorageError(file, e);
  }
}

/** Crée le dossier de données et resserre les droits de ce qui s'y trouve déjà. */
export function securePrivateDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tighten = (path: string, mode: number) => {
    try {
      if ((statSync(path).mode & 0o777) !== mode) chmodSync(path, mode);
    } catch {
      // Dossier monté par un autre utilisateur (volume) : ses droits ne nous appartiennent pas.
    }
  };
  tighten(dir, 0o700);
  for (const f of readdirSync(dir)) if (/\.(json|log|log\.1|tmp)$/.test(f)) tighten(join(dir, f), 0o600);
}

/** Copie des fichiers d'une version antérieure, faite une seule fois : permet de revenir en arrière. */
export function keepCopy(dir: string, into: string, names: string[]): boolean {
  const dest = join(dir, into);
  const found = names.filter((n) => existsSync(join(dir, n)));
  if (!found.length || existsSync(dest)) return false;
  mkdirSync(dest, { mode: 0o700 });
  for (const n of found) {
    copyFileSync(join(dir, n), join(dest, n));
    chmodSync(join(dest, n), 0o600);
  }
  return true;
}

const LOCK_STALE_MS = 2_000;

/** Verrou entre processus (le serveur et la commande en console) le temps d'une lecture puis écriture. */
export function withLock<T>(file: string, run: () => T): T {
  const lock = `${file}.lock`;
  const nap = new Int32Array(new SharedArrayBuffer(4));
  for (let k = 0; ; k++) {
    try {
      closeSync(openSync(lock, "wx", 0o600));
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw new StorageError(file, e);
      // Laissé par un processus mort : une écriture prend quelques millisecondes, pas des secondes.
      if (lockAge(lock) > LOCK_STALE_MS) rmSync(lock, { force: true });
      else if (k > 1500) throw new Error(`${file} est verrouillé`);
      else Atomics.wait(nap, 0, 0, 5);
    }
  }
  try {
    return run();
  } finally {
    rmSync(lock, { force: true });
  }
}

function lockAge(lock: string): number {
  try {
    return Date.now() - statSync(lock).mtimeMs;
  } catch {
    return 0;
  }
}
