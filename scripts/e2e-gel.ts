/*
 * La connexion d'un joueur gèle en pleine partie : un petit signe, puis un message, et au retour il est toujours là.
 *   pnpm build && pnpm e2e:gel
 */
import { BotClient } from "./lib/bot-client.ts";
import { withTripot } from "./lib/harness.mjs";
import { lagProxy } from "./lib/lag-proxy.ts";

type Turn = { at: number; look: string };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

process.exitCode = await withTripot("e2e:gel", async ({ join, invite, base, log }) => {
  const far = await lagProxy(base, 200, 15, 0);
  const host = await BotClient.join(await invite("Ana", { admin: true }), "Ana", Infinity);
  const must = async (a: Parameters<BotClient["act"]>[0]) => {
    const refusal = await host.act(a);
    if (refusal) throw new Error(`${a.t} refusé : ${refusal}`);
  };
  await must({ t: "room.create", game: "thestick" });
  const page = await join("Bob", `${base}/#salon=${host.room!.salon}`, {
    query: "fast",
    via: far.base,
    before: (p) =>
      p.addInitScript(() => {
        const Real = window.WebSocket;
        const seen = { opened: 0, closes: [] as number[], turns: [] as { at: number; look: string }[] };
        Object.assign(window, { __gel: seen });
        window.WebSocket = class extends Real {
          constructor(url: string | URL) {
            super(url);
            seen.opened++;
            this.addEventListener("close", (e) => seen.closes.push(e.code));
          }
        };
        const look = () => {
          const b = document.querySelector<HTMLElement>(".banner");
          const now = !b || b.hidden ? "rien" : b.classList.contains("sign") ? "signe" : "message";
          if (seen.turns.at(-1)?.look !== now) seen.turns.push({ at: Date.now(), look: now });
          setTimeout(look, 20);
        };
        look();
      }),
  });
  await page.locator("button:has-text('prêt')").first().dispatchEvent("click");
  await host.until(() => host.room!.players.length === 2 && host.room!.players.every((p) => p.host || p.ready), 15_000);
  await must({ t: "room.start" });
  await page.locator(".stick").first().waitFor();
  await sleep(4000);

  type Seen = { opened: number; closes: number[]; turns: Turn[] };
  const read = () => page.evaluate(() => (window as unknown as { __gel: Seen }).__gel);
  const calm = await read();
  if (calm.turns.at(-1)!.look !== "rien") throw new Error("alerte sans raison");
  for (const ms of [250, 700, 3000, 8000]) {
    const from = Date.now();
    far.freeze(ms);
    await sleep(400);
    if (ms === 700) await sleep(150), await page.screenshot({ path: "e2e-out/gel-signe.png" });
    await sleep(ms > 1000 ? 1400 : 0);
    if (ms === 3000) await page.screenshot({ path: "e2e-out/gel-message.png" });
    await sleep(from + ms + 1500 - Date.now());
    const s = await read();
    const turns = s.turns.filter((t) => t.at >= from).map((t) => ({ look: t.look, at: t.at - from }));
    log(`gel de ${ms} ms :`, turns.map((t) => `${t.look} à ${t.at} ms`).join(", ") || "rien");
    const want = ms <= 250 ? [] : ms < 1000 ? ["signe", "rien"] : ["signe", "message", "rien"];
    if (JSON.stringify(turns.map((t) => t.look)) !== JSON.stringify(want)) throw new Error(`attendu : ${want.join(", ") || "rien"}`);
    if (s.opened !== calm.opened || s.closes.length !== calm.closes.length) throw new Error(`connexion fermée au retour : ${s.closes.join(", ")}`);
  }
  far.close();
});
process.exit();
