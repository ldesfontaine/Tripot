/*
 * Un joueur loin, à côté d'un joueur proche : relais TCP local qui retarde les octets dans les deux
 * sens, avec gigue et pertes retransmises, comme le simulateur de la plateforme (jamais dans le désordre).
 */
import { connect, createServer, type AddressInfo } from "node:net";
import { LagQueue } from "../../packages/shared/src/lag.ts";

/** Ouvre un relais vers `base` ; `rtt` : aller-retour ajouté (ms). Retourne son adresse et de quoi le fermer. */
export async function lagProxy(base: string, rtt: number, jitterMs = 15, loss = 0.02): Promise<{ base: string; close: () => void }> {
  const port = Number(new URL(base).port);
  const lag = { latencyMs: rtt / 2, jitterMs, loss };
  const server = createServer((near) => {
    const far = connect(port, "127.0.0.1");
    for (const [from, to] of [[near, far], [far, near]] as const) {
      const queue = new LagQueue({ ...lag });
      from.setNoDelay(true);
      from.on("data", (d) => queue.push(() => void (to.destroyed || to.write(d))));
      from.on("close", () => queue.push(() => to.destroy()));
      from.on("error", () => to.destroy());
    }
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}
