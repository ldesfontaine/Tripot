import { isLagActive } from "@tripot/shared";
import { loadConfig } from "./config.js";
import { InviteStore, inviteLink } from "./invites.js";
import { createTripotServer } from "./server.js";

const log = (msg: string) => console.log(`[${new Date().toISOString()}] ${msg}`);

const config = loadConfig();
const invites = new InviteStore(config.dataDir);

function banner(title: string, link: string): void {
  const line = "─".repeat(Math.min(100, link.length + 4));
  console.log(`\n${line}\n  ${title}\n  ${link}\n${line}\n`);
}

if (config.dev) {
  // Dev : un lien d'hôte neuf à chaque démarrage, qui pointe sur Vite.
  banner("Tripot (dev) · ouvre ce lien pour jouer en hôte :", inviteLink(config.publicUrl, invites.renewHost("hôte (dev)")));
} else if (invites.active().length === 0) {
  banner("Tripot · lien d'hôte (affiché une seule fois) :", inviteLink(config.publicUrl, invites.renewHost("hôte")));
} else {
  log("Lien d'hôte perdu ? `pnpm invite host` en génère un nouveau (l'ancien est révoqué).");
}

const server = createTripotServer(config, invites, log);
const addr = await server.listen();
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
