import { sanitizeName } from "@tripot/shared";
import { AccountStore } from "./accounts/accounts.js";
import { loadConfig } from "./config.js";
import { securePrivateDir } from "./files.js";
import { InviteStore, hostLink, inviteLink } from "./invites.js";

/*
 * Commande en console. Elle ne touche jamais aux comptes : elle crée des liens à usage unique, que le
 * serveur applique quand on les ouvre. Elle marche donc serveur allumé ou éteint.
 */

const [cmd, ...args] = process.argv.slice(2);
const config = loadConfig();
securePrivateDir(config.dataDir);
const invites = new InviteStore(config.dataDir);
const accounts = new AccountStore(config.dataDir);

const show = (title: string, token: string, until: string): void => {
  console.log(`${title}\n  ${inviteLink(config.publicUrl, token)}`);
  console.log(`Il sert une seule fois, pendant ${until}, et n'est affiché qu'ici.`);
};

switch (cmd) {
  case "host": {
    const owner = accounts.owner();
    const { token, first } = hostLink(invites, owner);
    show(first ? "Lien pour créer le compte d'hôte :" : `Lien pour choisir un nouveau mot de passe d'hôte (${owner!.name}) :`, token, first ? "24 heures" : "une heure");
    if (!first) console.log("L'ancien mot de passe reste valable jusque-là ; ensuite, toutes ses sessions sont coupées.");
    break;
  }
  case "create": {
    const admin = args.includes("--admin");
    const label = args.filter((a) => a !== "--admin").join(" ").trim();
    show(`Invitation${label ? ` pour ${label}` : ""}${admin ? ", avec les droits d'administration" : ""} :`, invites.create(label || "invité", admin ? "admin" : "player").token, "7 jours");
    break;
  }
  case "reset": {
    const name = sanitizeName(args.join(" "));
    const account = name ? accounts.named(name) : undefined;
    if (!account) {
      console.error("Usage : pnpm invite reset <pseudo> (voir « pnpm invite list »)");
      process.exit(1);
    }
    show(`Lien pour choisir un nouveau mot de passe (${account.name}) :`, invites.create(account.name, "rescue", account.id).token, "une heure");
    if (account.disabled) console.log("Ce compte est désactivé : ouvrir ce lien le réactive.");
    break;
  }
  case "list": {
    const all = accounts.list();
    console.log(all.length ? "Comptes :" : "Aucun compte.");
    for (const a of all) console.log(`  ${a.name}${a.admin ? ", administration" : ""}${a.disabled ? ", DÉSACTIVÉ" : ""}, depuis le ${a.createdAt.slice(0, 10)}`);
    const open = invites.active();
    console.log(open.length ? "Liens en attente :" : "Aucun lien en attente.");
    for (const i of open) console.log(`  ${i.id}  ${i.label}, ${i.account ? "mot de passe" : i.kind === "player" ? "invitation" : "invitation avec administration"}, ${i.expiresAt ? `jusqu'au ${i.expiresAt.slice(0, 16).replace("T", " ")} UTC` : "sans limite (d'avant les comptes)"}`);
    break;
  }
  case "revoke": {
    const id = args[0];
    if (!id) {
      console.error("Usage : pnpm invite revoke <id>");
      process.exit(1);
    }
    console.log(invites.revoke(id) ? `Lien ${id} annulé.` : `Introuvable, déjà utilisé ou expiré : ${id}`);
    break;
  }
  default:
    console.log(`Usage : pnpm invite <commande>
  host                     compte d'hôte : le créer, ou retrouver l'accès (mot de passe perdu)
  create [nom] [--admin]   invitation à usage unique, 7 jours
  reset <pseudo>           nouveau mot de passe pour ce compte
  list                     comptes et liens en attente
  revoke <id>              annule un lien`);
}
