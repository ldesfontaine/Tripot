import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { currentColor } from "@tripot/shared";
import { writePrivate } from "../files.js";
import { shortId } from "../ids.js";
import { PASSWORD_HASH } from "./password.js";

/*
 * Comptes : data/accounts.json. Seul le serveur l'écrit ; la commande en console ne fait que le lire
 * (elle agit en créant des liens, voir invites.ts, ou des demandes, voir demotions.ts), il n'y a donc jamais
 * deux écrivains.
 */

const AccountSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Empreinte scrypt, sel compris (voir password.ts). */
  password: z.string().regex(PASSWORD_HASH),
  admin: z.boolean(),
  disabled: z.boolean(),
  createdAt: z.string(),
  color: z.number().transform(currentColor).nullable().default(null),
});
const FileSchema = z.object({ v: z.literal(1), accounts: z.array(AccountSchema) });

export type Account = z.infer<typeof AccountSchema>;

/** Deux pseudos qui se lisent pareil n'en font qu'un : ni majuscules, ni accents, ni doubles espaces. */
export const nameKey = (name: string): string => name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Lettres qu'une décomposition ne ramène pas à leur base. */
const FOLD: Record<string, string> = { ı: "i", ł: "l", ø: "o", đ: "d", ð: "d", ħ: "h", ŧ: "t", ŋ: "n", ĸ: "k", œ: "oe", æ: "ae", ß: "ss", þ: "p" };

/**
 * Ce que l'œil retient d'un pseudo : « Iucio », « Lucio. » ou « L ucio » se lisent « Lucio ». Sert à refuser un
 * sosie à la création, pas à se connecter.
 */
export const nameLook = (name: string): string =>
  nameKey(name)
    .replace(/[^a-z0-9]/g, (c) => FOLD[c] ?? (/[ _\-'.]/.test(c) ? "" : c))
    .replace(/[i1]/g, "l")
    .replace(/0/g, "o")
    .replace(/rn/g, "m")
    .replace(/vv/g, "w");

export class AccountStore {
  private readonly file: string;
  private readonly byId = new Map<string, Account>();
  private readonly byName = new Map<string, Account>();

  /** Un changement gardé en mémoire attend que le disque l'accepte. */
  private stale = false;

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
    this.stale = false;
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

  /** Un compte dont le pseudo est le même, ou se lit pareil. */
  lookalike(name: string): Account | undefined {
    const look = nameLook(name);
    return this.named(name) ?? this.list().find((a) => look !== "" && nameLook(a.name) === look);
  }

  /** Le compte de l'hôte : le plus ancien des administrateurs. */
  owner(): Account | undefined {
    return this.list().find((a) => a.admin);
  }

  add(o: { name: string; password: string; admin: boolean }): Account {
    if (this.named(o.name)) throw new Error("pseudo déjà pris");
    const a: Account = { id: shortId(), ...o, disabled: false, createdAt: new Date().toISOString(), color: null };
    this.index(a);
    try {
      this.save();
    } catch (e) {
      this.unindex(a);
      throw e;
    }
    return a;
  }

  /** Défait add() quand la suite n'a pas pu se faire. */
  remove(a: Account): void {
    this.unindex(a);
    this.stale = true;
  }

  /**
   * Efface un compte. Si le disque refuse, il est parti quand même, tout de suite, et le fichier suivra dès que possible : l'erreur remonte pour
   * que cela se sache.
   */
  erase(a: Account): void {
    this.remove(a);
    this.save();
  }

  private unindex(a: Account): void {
    this.byId.delete(a.id);
    this.byName.delete(nameKey(a.name));
  }

  /**
   * Si le disque refuse, le changement est annulé et l'erreur remonte. `insist` : il vaut quand même, tout de
   * suite, et sera écrit dès que possible (désactiver un compte ne peut pas attendre qu'on vide le disque).
   */
  update(a: Account, patch: Partial<Pick<Account, "password" | "disabled" | "color" | "admin">>, insist = false): void {
    const before = { ...a };
    Object.assign(a, patch);
    try {
      this.save();
    } catch (e) {
      if (insist) this.stale = true;
      else Object.assign(a, before);
      throw e;
    }
  }

  /** Réessaie d'écrire ce qui attend. */
  flush(): void {
    if (this.stale) this.save();
  }
}
