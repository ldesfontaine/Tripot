/* Un serveur STUN de poche pour les essais : il dit à qui le demande son adresse vue d'ici, et compte. Usage : stun.mjs <port> <fichier> */
import { createSocket } from "node:dgram";
import { appendFileSync } from "node:fs";

const [port, out] = process.argv.slice(2);
const socket = createSocket("udp4");
socket.on("message", (m, from) => {
  if (m.length < 20 || m.readUInt16BE(0) !== 1) return;
  appendFileSync(out, `${Date.now()} ${from.address}\n`);
  const r = Buffer.alloc(32);
  r.writeUInt16BE(0x0101, 0);
  r.writeUInt16BE(12, 2);
  m.copy(r, 4, 4, 20);
  r.writeUInt16BE(0x0020, 20);
  r.writeUInt16BE(8, 22);
  r[25] = 1;
  r.writeUInt16BE(from.port ^ 0x2112, 26);
  from.address.split(".").forEach((x, k) => (r[28 + k] = Number(x) ^ [0x21, 0x12, 0xa4, 0x42][k]));
  socket.send(r, from.port, from.address);
});
socket.bind(Number(port), "0.0.0.0");
