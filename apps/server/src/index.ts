import { isLagActive } from "@tripot/shared";
import { loadConfig } from "./config.js";
import { InviteStore, inviteLink } from "./invites.js";
import { createTripotServer } from "./server.js";

const log = (msg: string) => console.log(`[${new Date().toISOString()}] ${msg}`);

const config = loadConfig();
const invites = new InviteStore(config.dataDir);

if (invites.active().length === 0) {
  const { token } = invites.create("hôte");
  log("Aucune invitation active : création d'une invitation « hôte ».");
  log(`Ouvre ce lien (affiché une seule fois) : ${inviteLink(config.publicUrl, token)}`);
  log("Autres joueurs : pnpm invite create <nom>");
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
