/*
 * Compte d'un joueur de playtest : créé une fois avec un lien d'invitation, puis retrouvé à chaque
 * lancement (cookies gardés dans un fichier privé, par serveur et par nom).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Visitor, login, signup } from "../lib/account.ts";

export const DIR = join(tmpdir(), "tripot-playtest");
export const serverDir = (url: string) => join(DIR, new URL(url).host.replace(/[^\w.-]/g, "_"));
export const fileName = (name: string) => name.replace(/[^\w-]/g, "_");
const accountFile = (name: string, url: string) => join(serverDir(url), `${fileName(name)}.compte`);

const part = (s: string | undefined, key: string) => new RegExp(`#(?:.*&)?${key}=([A-Za-z0-9_-]+)`).exec(s ?? "")?.[1];

function save(name: string, url: string, v: Visitor): Visitor {
  mkdirSync(serverDir(url), { recursive: true, mode: 0o700 });
  writeFileSync(accountFile(name, url), JSON.stringify(Object.fromEntries(v.jar)), { mode: 0o600 });
  return v;
}

export function forget(name: string, url: string): void {
  rmSync(accountFile(name, url), { force: true });
}

/** `--invite` : lien d'invitation, la première fois. `--salon` (ou un lien de salle donné à --invite) : où s'asseoir. */
export async function identify(name: string, url: string, opt: Record<string, string>): Promise<{ who: Visitor; salon: string | undefined }> {
  const pseudo = opt.pseudo ?? name;
  const salon = part(opt.salon, "salon") ?? part(opt.invite, "salon");
  const file = accountFile(name, url);
  if (existsSync(file)) {
    const known = new Visitor(url, JSON.parse(readFileSync(file, "utf8")) as Record<string, string>);
    if ((await known.session()).body.me) return { who: save(name, url, known), salon };
  }
  if (part(opt.invite, "invite")) return { who: save(name, url, await signup(`${new URL(url).origin}/#invite=${part(opt.invite, "invite")}`, pseudo)), salon };
  // Compte existant : par l'environnement, pour que le mot de passe n'apparaisse pas dans la liste des processus.
  if (process.env.TRIPOT_MDP) return { who: save(name, url, await login(url, pseudo, process.env.TRIPOT_MDP)), salon };
  throw new Error(`« ${name} » n'a pas de compte ici : donne --invite <lien d'invitation> (pnpm invite create ${name}), ou TRIPOT_MDP pour un compte existant`);
}
