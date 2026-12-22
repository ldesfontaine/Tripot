import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { writePrivate } from "../files.js";
import { shortId } from "../ids.js";
import { PASSWORD_HASH } from "./password.js";

/*
 * Comptes : data/accounts.json. Seul le serveur l'écrit ; la commande en console ne fait que le lire
 * (elle agit en créant des liens, voir invites.ts), il n'y a donc jamais deux écrivains.
 */

const AccountSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Empreinte scrypt, sel compris (voir password.ts). */
  password: z.string().regex(PASSWORD_HASH),
  admin: z.boolean(),
  disabled: z.boolean(),
  createdAt: z.string(),
  color: z.number().nullable().default(null),
});
const FileSchema = z.object({ v: z.literal(1), accounts: z.array(AccountSchema) });

export type Account = z.infer<typeof AccountSchema>;

/** Deux pseudos qui se lisent pareil n'en font qu'un : ni majuscules, ni accents, ni doubles espaces. */
export const nameKey = (name: string): string => name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

export class AccountStore {
  private readonly file: string;
  private readonly byId = new Map<string, Account>();
  private readonly byName = new Map<string, Account>();

  /** Un fichier illisible lève une erreur : on ne démarre pas comme si personne n'avait de compte. */
  constructor(dataDir: string) {
    this.file = join(dataDir, "accounts.json");
    if (!existsSync(this.file)) return;
    for (const a of FileSchema.parse(JSON.parse(readFileSync(this.file, "utf8"))).accounts) this.index(a);
  }

  private index(a: Account): void {
    this.byId.set(a.id, a);
    this.byName.set(nameKey(a.name), a);
  }

  private save(): void {
    writePrivate(this.file, JSON.stringify({ v: 1, accounts: [...this.byId.values()] }, null, 1));
  }

  list(): Account[] {
    return [...this.byId.values()];
  }

  get(id: string): Account | undefined {
    return this.byId.get(id);
  }

  named(name: string): Account | undefined {
    return this.byName.get(nameKey(name));
  }

  /** Le compte de l'hôte : le plus ancien des administrateurs. */
  owner(): Account | undefined {
    return this.list().find((a) => a.admin);
  }

  add(o: { name: string; password: string; admin: boolean }): Account {
    if (this.named(o.name)) throw new Error("pseudo déjà pris");
    const a: Account = { id: shortId(), ...o, disabled: false, createdAt: new Date().toISOString(), color: null };
    this.index(a);
    this.save();
    return a;
  }

  update(a: Account, patch: Partial<Pick<Account, "password" | "disabled" | "color">>): void {
    Object.assign(a, patch);
    this.save();
  }
}
