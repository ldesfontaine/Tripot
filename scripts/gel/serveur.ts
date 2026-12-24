/** Serveur de l'essai de gel : une page, un match de palets par le module commun, et un témoin qui envoie sans se retenir. */
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { FixedStep } from "../../apps/server/src/realtime.ts";
import { newDisc, palets } from "../../packages/shared/src/net/bench/palets.ts";
import { NetHost } from "../../packages/shared/src/net/index.ts";

const require = createRequire(import.meta.url);
const { buildSync } = createRequire(require.resolve("tsx/package.json"))("esbuild") as { buildSync(o: object): { outputFiles: { text: string }[] } };
const here = dirname(new URL(import.meta.url).pathname);
const script = buildSync({ entryPoints: [resolve(here, "page.ts")], bundle: true, write: false, format: "esm", target: "es2022" }).outputFiles[0]!.text;

const http = createServer((req, res) => {
  const js = req.url === "/page.js";
  res.writeHead(200, { "content-type": js ? "text/javascript" : "text/html" }).end(js ? script : '<!doctype html><script type="module" src="/page.js"></script>');
});
const host = new NetHost(palets, newDisc(2), ["a", "b"]);
const peers: Record<string, WebSocket | undefined> = {};
new WebSocketServer({ server: http, perMessageDeflate: false }).on("connection", (ws, req) => {
  const role = req.url === "/jeu" ? "jeu" : "temoin";
  peers[role] = ws;
  ws.on("message", (data) => role === "jeu" && host.input("a", new Uint8Array(data as Buffer)));
  ws.on("error", () => ws.terminate());
});
const loop = new FixedStep(1000 / 60);
let n = 0;
setInterval(
  () =>
    loop.run(() => {
      host.step();
      const bytes = host.snapshotFor("a");
      if (bytes) peers.jeu?.send(bytes);
      if (++n % 3 === 0) peers.temoin?.send(new Uint8Array(40));
    }),
  4,
);
http.listen(8080, "10.9.0.1");
