import { sanitizeName } from "@tripot/shared";
import { AccountStore } from "./accounts/accounts.js";
import { loadConfig } from "./config.js";
import { orderDemotion, pendingDemotions } from "./demotions.js";
import { securePrivateDir } from "./files.js";
import { InviteStore, hostLink, inviteLink } from "./invites.js";

/*
 * Commande en console. Elle ne touche jamais aux comptes : elle crée des liens à usage unique, que le
 * serveur applique quand on les ouvre, ou lui laisse une demande de retrait de rôle. Elle marche donc serveur
 * allumé ou éteint.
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
    show(`Invitation${label ? ` pour ${label}` : ""}${admin ? ", avec les droits d'administration" : ""} :`, invites.create(label || "invité", admin ? "admin" : "player", undefined, "console").token, "7 jours");
    break;
  }
  case "reset": {
    const name = sanitizeName(args.join(" "));
    const account = name ? accounts.named(name) : undefined;
    if (!account) {
      console.error("Usage : pnpm invite reset <pseudo> (voir « pnpm invite list »)");
      process.exit(1);
    }
    show(`Lien pour choisir un nouveau mot de passe (${account.name}) :`, invites.create(account.name, "rescue", account.id, "console").token, "une heure");
    if (account.disabled) console.log("Ce compte est désactivé : ouvrir ce lien le réactive.");
    break;
  }
  case "demote": {
    const name = sanitizeName(args.join(" "));
    const account = name ? accounts.named(name) : undefined;
    if (!account) {
      console.error("Usage : pnpm invite demote <pseudo> (voir « pnpm invite list »)");
      process.exit(1);
    }
    const owner = accounts.owner();
    if (account.id === owner?.id) {
      console.error(`${account.name} est le compte d'hôte : son rôle ne se retire pas.`);
      process.exit(1);
    }
    if (!account.admin) {
      console.error(`${account.name} n'est pas administrateur.`);
      process.exit(1);
    }
    orderDemotion(config.dataDir, account.id);
    const cancelled = invites.revokeLinksOf(account.id);
    // Le serveur allumé applique la demande en moins d'une seconde.
    for (let k = 0; k < 30 && pendingDemotions(config.dataDir).includes(account.id); k++) await new Promise((r) => setTimeout(r, 100));
    console.log(
      pendingDemotions(config.dataDir).includes(account.id)
        ? `Retrait enregistré pour ${account.name}. Le serveur ne l'a pas encore appliqué : il le fera à son démarrage.`
        : `${account.name} n'est plus administrateur.`,
    );
    console.log(`Liens annulés : ${cancelled}.`);
    const others = accounts.list().filter((a) => a.admin && a.id !== owner?.id && a.id !== account.id);
    if (others.length) console.log(`Autres administrateurs, à vérifier s'il a pu les créer : ${others.map((a) => a.name).join(", ")}.`);
    break;
  }
  case "list": {
    const all = accounts.list();
    const demoting = pendingDemotions(config.dataDir);
    console.log(all.length ? "Comptes :" : "Aucun compte.");
    for (const a of all) console.log(`  ${a.name}${a.admin ? (demoting.includes(a.id) ? ", retrait de l'administration en attente" : ", administration") : ""}${a.disabled ? ", DÉSACTIVÉ" : ""}, depuis le ${a.createdAt.slice(0, 10)}`);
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
  demote <pseudo>          retire le rôle d'administrateur (jamais à l'hôte)
  list                     comptes et liens en attente
  revoke <id>              annule un lien`);
}
