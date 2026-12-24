import { existsSync, readdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";

/*
 * Le cache de Vite d'un outil, sur le disque du projet (e2e-out, ignoré par git) : /tmp est souvent en mémoire vive, chaque cache y prend vingt
 * mégaoctets. Il s'efface à la fin, même après une erreur ou une interruption ; ce qu'un arrêt brutal a laissé part au lancement suivant.
 */
const ROOT = resolve("e2e-out/vite");

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // Vivant, mais à quelqu'un d'autre.
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};
/** Efface les caches dont l'outil n'est plus là. */
export function sweep(root = ROOT): void {
  if (!existsSync(root)) return;
  for (const name of readdirSync(root)) {
    const pid = Number(/-(\d+)$/.exec(name)?.[1]);
    if (pid && !alive(pid)) rmSync(resolve(root, name), { recursive: true, force: true });
  }
}

/** Un dossier de cache propre à ce processus : à donner à Vite dans `cacheDir`. */
export function viteCache(name: string): string {
  sweep();
  const dir = resolve(ROOT, `${name}-${process.pid}`);
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]] as const) process.once(signal, () => process.exit(code));
  return dir;
}
