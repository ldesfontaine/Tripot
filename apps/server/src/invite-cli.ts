import { loadConfig } from "./config.js";
import { InviteStore, inviteLink } from "./invites.js";

const [cmd, ...args] = process.argv.slice(2);
const config = loadConfig();
const store = new InviteStore(config.dataDir);

switch (cmd) {
  case "create": {
    const label = args.join(" ").trim() || "invité";
    const { invite, token } = store.create(label);
    console.log(`Invitation « ${invite.label} » (${invite.id}) :\n  ${inviteLink(config.publicUrl, token)}`);
    console.log("Ce lien n'est affiché qu'une fois. Envoie-le par un canal privé.");
    break;
  }
  case "host": {
    const t = store.renewHost("hôte");
    console.log(`Nouveau lien d'hôte (l'ancien est révoqué) :\n  ${inviteLink(config.publicUrl, t)}`);
    break;
  }
  case "list":
    for (const i of store.list()) console.log(`${i.id}  ${i.revoked ? "RÉVOQUÉE" : "active  "}  ${i.createdAt}  ${i.label}`);
    if (store.list().length === 0) console.log("Aucune invitation.");
    break;
  case "revoke": {
    const id = args[0];
    if (!id) {
      console.error("Usage : pnpm invite revoke <id>");
      process.exit(1);
    }
    console.log(store.revoke(id) ? `Invitation ${id} révoquée (sessions coupées à chaud).` : `Introuvable ou déjà révoquée : ${id}`);
    break;
  }
  default:
    console.log("Usage : pnpm invite <host | create [nom] | list | revoke <id>>");
}
