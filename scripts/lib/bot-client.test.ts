import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../apps/server/src/config.js";
import { InviteStore, inviteLink } from "../../apps/server/src/invites.js";
import { createTripotServer } from "../../apps/server/src/server.js";
import { BotClient } from "./bot-client.js";

/* Le robot de l'endurance face au vrai serveur. */

const dir = mkdtempSync(join(tmpdir(), "tripot-bot-"));
let server: ReturnType<typeof createTripotServer>;
let invites: InviteStore;
const link = (name: string, admin = false) => inviteLink(base, invites.create(name, admin ? "admin" : "player").token);
let base = "";
beforeAll(async () => {
  invites = new InviteStore(dir);
  server = createTripotServer(loadConfig({ TRIPOT_PORT: "0", TRIPOT_DATA_DIR: dir, TRIPOT_STATIC_DIR: "none" }, dir), invites);
  base = `http://127.0.0.1:${(await server.listen()).port}`;
});
afterAll(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("robot", () => {
  // Panne de l'endurance 0.6.1, après 95 minutes : le coup préparé au calendrier partait dans l'arène.
  it("oublie le coup qu'il préparait quand la table passe au jeu suivant", async () => {
    const host = await BotClient.join(link("Ana", true), "Ana", Infinity);
    expect(await host.act({ t: "room.create", game: "jour-de-paie" })).toBeNull();
    const bot = await BotClient.join(link("Bob"), "Bob", 400, `${base}/#salon=${host.room!.salon}`);
    const allReady = () => host.until(() => host.room!.players.length === 2 && host.room!.players.every((p) => p.host || p.ready), 5000);
    const once = vi.spyOn(bot, "once");
    await allReady();
    expect(await host.act({ t: "room.start" })).toBeNull();
    await bot.until(() => bot.room?.phase === "playing", 5000);
    // Il réfléchit encore (400 ms) : l'hôte arrête et lance TheStick aussitôt.
    expect(await host.act({ t: "room.end" })).toBeNull();
    expect(await host.act({ t: "room.game", game: "thestick" })).toBeNull();
    await allReady();
    expect(await host.act({ t: "room.start" })).toBeNull();
    await new Promise((r) => setTimeout(r, 700));
    expect(bot.room).toMatchObject({ game: "thestick", phase: "playing" });
    expect(once).not.toHaveBeenCalled();
    host.close();
    bot.close();
  }, 15_000);
});
