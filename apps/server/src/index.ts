import { GAME_DEFS, isLagActive, type GameDefinition } from "@tripot/shared";
import { loadConfig } from "./config.js";
import { InviteStore, hostLink, inviteLink } from "./invites.js";
import { createTripotServer } from "./server.js";

// Sortie coupée ou disque plein sous le journal : on perd des lignes, pas le serveur.
for (const s of [process.stdout, process.stderr]) s.on("error", () => {});
const log = (msg: string) => console.log(`[${new Date().toISOString()}] ${msg}`);

const config = loadConfig();
const invites = new InviteStore(config.dataDir);

function banner(title: string, link: string): void {
  const line = "─".repeat(Math.min(100, link.length + 4));
  console.log(`\n${line}\n  ${title}\n  ${link}\n${line}\n`);
}

const server = createTripotServer(config, invites, log);
// Tant que l'hôte n'a pas de compte, chaque démarrage affiche un lien pour le créer.
if (!server.accounts.owner()) banner("Tripot · lien pour créer le compte d'hôte (une seule fois, 24 heures) :", inviteLink(config.publicUrl, hostLink(invites, undefined).token));
else log("Mot de passe d'hôte perdu ? `pnpm invite host` donne un lien pour en choisir un autre.");

for (const g of GAME_DEFS as readonly GameDefinition[]) g.realtime?.prepare?.();
const addr = await server.listen();
if (config.proxies.names.length) log(`Proxys déclarés : ${config.proxies.names.join(", ")}`);
log(`Tripot écoute sur ${config.tls ? "https" : "http"}://${addr.address}:${addr.port} (WebSocket /ws)`);
if (isLagActive(config.lag)) {
  log(`Simulation réseau : ${config.lag.latencyMs} ms ± ${config.lag.jitterMs} ms, perte ${config.lag.loss * 100} %`);
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    log("Arrêt.");
    void server.close().then(() => process.exit(0));
  });
}
